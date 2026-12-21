/** Pure Persistent Calendar Context & Intelligent Default Selection core.
 *  Recognizes Alice's integrated calendar as default, persists role-to-calendar mappings,
 *  handles overnight shifts, and distinguishes missing roster data from confirmed empty rosters. */

export type CalendarRole = 'personal' | 'family' | 'work' | 'training' | 'roster';

export type CalendarAssignmentConfig = {
  integratedDefault: true;
  defaultCalendarId: string | null;
  roleCalendars: Record<CalendarRole, string[]>;
  shiftRotation: 'day' | 'night';
  overnightCutoffHour: number; // e.g., 6 AM for overnight shifts
  lastSyncedAt: number | null;
  staleThresholdMs: number;
};

export function defaultCalendarConfig(): CalendarAssignmentConfig {
  return {
    integratedDefault: true,
    defaultCalendarId: null,
    roleCalendars: {
      personal: [],
      family: [],
      work: [],
      training: [],
      roster: [],
    },
    shiftRotation: 'day',
    overnightCutoffHour: 6,
    lastSyncedAt: null,
    staleThresholdMs: 30 * 60 * 1000,
  };
}

export function assignRoleCalendar(
  cfg: CalendarAssignmentConfig,
  role: CalendarRole,
  calendarId: string,
  makeDefault = false,
): CalendarAssignmentConfig {
  const id = calendarId.trim();
  if (!id) throw Error('Calendar identifier is required.');
  const existing = cfg.roleCalendars[role] ?? [];
  const nextList = existing.includes(id) ? existing : [...existing, id];
  return {
    ...cfg,
    defaultCalendarId: makeDefault || !cfg.defaultCalendarId ? id : cfg.defaultCalendarId,
    roleCalendars: { ...cfg.roleCalendars, [role]: nextList },
  };
}

export type CalendarQueryPlan = {
  intent: 'open_calendar' | 'roster_personnel' | 'availability' | 'schedule_lookup' | 'workout_coordination' | 'modify_event';
  rolesToConsult: CalendarRole[];
  calendarIds: string[];
  needsClarification: boolean;
  clarificationReason: string | null;
  isStale: boolean;
  rosterAvailability: 'available' | 'missing_source' | 'confirmed_empty';
};

export function planCalendarQuery(
  cfg: CalendarAssignmentConfig,
  query: string,
  opts: { now?: number; rosterLoaded?: boolean; rosterEntryCount?: number } = {},
): CalendarQueryPlan {
  const now = opts.now ?? Date.now();
  const q = String(query ?? '').toLowerCase();
  const isStale = !cfg.lastSyncedAt || now - cfg.lastSyncedAt > cfg.staleThresholdMs;

  let intent: CalendarQueryPlan['intent'] = 'schedule_lookup';
  let roles: CalendarRole[] = ['personal', 'work'];

  if (/\b(open|show)\b.*\bcalendar\b/.test(q)) {
    intent = 'open_calendar';
    roles = ['personal', 'family', 'work'];
  } else if (/\b(who'?s working|who is working|working with me|shift roster|on duty|tonight|desk|patrol)\b/.test(q)) {
    intent = 'roster_personnel';
    roles = ['roster', 'work'];
  } else if (/\b(workout|beyondrep|gym|train)\b/.test(q)) {
    intent = 'workout_coordination';
    roles = ['training', 'work', 'personal'];
  } else if (/\b(available|free|off next|day off|days off|conflict)\b/.test(q)) {
    intent = 'availability';
    roles = ['personal', 'family', 'work', 'roster'];
  } else if (/\b(move|reschedule|add|schedule|create|cancel|delete)\b/.test(q)) {
    intent = 'modify_event';
    roles = ['personal', 'work'];
  }

  const calendarIds = [...new Set(roles.flatMap((r) => cfg.roleCalendars[r] ?? []))];
  if (!calendarIds.length && cfg.defaultCalendarId) calendarIds.push(cfg.defaultCalendarId);

  const rosterAvailability: CalendarQueryPlan['rosterAvailability'] =
    opts.rosterLoaded === false
      ? 'missing_source'
      : opts.rosterLoaded === true && (opts.rosterEntryCount ?? 0) === 0
        ? 'confirmed_empty'
        : 'available';

  // Never ask which app/calendar to open when Alice's integrated calendar default is established
  const needsClarification =
    intent === 'modify_event' &&
    !/\b(personal|family|work|training)\b/.test(q) &&
    !cfg.defaultCalendarId &&
    calendarIds.length > 1;

  return {
    intent,
    rolesToConsult: roles,
    calendarIds,
    needsClarification,
    clarificationReason: needsClarification ? 'Multiple calendars are configured without a default destination.' : null,
    isStale,
    rosterAvailability,
  };
}
