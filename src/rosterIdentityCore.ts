/** Pure Lieutenant Richards Permanent Shift Roster & Pronunciation Intelligence core (AL-18 to AL-21). */

export const PERMANENT_ROSTER_HEADING = [
  'Marine Corps Police Department',
  'MCLB Albany',
  'Shift Roster',
  'Lieutenant Richards',
] as const;

export type ShiftRotation = 'day' | 'night';
export type DutyAssignment = 'desk' | 'patrol' | 'access_control' | 'supervisor' | 'off' | 'leave' | 'training';

export type PersonnelRecord = {
  id: string;
  firstName: string;
  lastName: string;
  rank: string;
  preferredName?: string;
  pronunciation?: string;
  spokenAliases: string[]; // e.g., ["False"] for "Fultz"
  permanentMember: boolean;
  defaultAssignment: DutyAssignment;
  notes?: string;
  createdAt: number;
  updatedAt: number;
};

export type DailyAssignmentOverride = {
  date: string; // YYYY-MM-DD
  personId: string;
  assignment: DutyAssignment;
  shiftTime?: string;
  updatedAt: number;
};

export type ShiftRosterState = {
  heading: readonly string[];
  currentRotation: ShiftRotation;
  personnel: PersonnelRecord[];
  dailyOverrides: DailyAssignmentOverride[];
};

export function createShiftRosterState(): ShiftRosterState {
  return {
    heading: PERMANENT_ROSTER_HEADING,
    currentRotation: 'day',
    personnel: [],
    dailyOverrides: [],
  };
}

/** Rotation changes NEVER rename the permanent Lieutenant Richards shift identity. */
export function setRotation(state: ShiftRosterState, rotation: ShiftRotation): ShiftRosterState {
  return { ...state, currentRotation: rotation, heading: PERMANENT_ROSTER_HEADING };
}

/** Resolves a spoken/transcribed name against authoritative spelling & spoken aliases (e.g., "False" -> "Fultz"). */
export function resolvePersonnelByName(state: ShiftRosterState, spokenOrWritten: string): PersonnelRecord | null {
  const q = String(spokenOrWritten ?? '').trim().toLowerCase();
  if (!q) return null;
  for (const p of state.personnel) {
    const full = `${p.firstName} ${p.lastName}`.trim().toLowerCase();
    const ranked = `${p.rank} ${p.lastName}`.trim().toLowerCase();
    if (
      p.lastName.toLowerCase() === q ||
      p.firstName.toLowerCase() === q ||
      full === q ||
      ranked === q ||
      p.preferredName?.toLowerCase() === q ||
      p.spokenAliases.some((a) => a.toLowerCase() === q)
    ) {
      return p;
    }
  }
  return null;
}

export function addOrUpdateAlias(
  state: ShiftRosterState,
  personId: string,
  spokenAlias: string,
  pronunciation?: string,
  now = Date.now(),
): ShiftRosterState {
  const alias = spokenAlias.trim();
  return {
    ...state,
    personnel: state.personnel.map((p) => {
      if (p.id !== personId) return p;
      const aliases = alias && !p.spokenAliases.some((a) => a.toLowerCase() === alias.toLowerCase())
        ? [...p.spokenAliases, alias]
        : p.spokenAliases;
      return { ...p, spokenAliases: aliases, pronunciation: pronunciation ?? p.pronunciation, updatedAt: now };
    }),
  };
}

/** Today's override does NOT mutate permanent membership or defaultAssignment. */
export function assignForDate(
  state: ShiftRosterState,
  date: string,
  personId: string,
  assignment: DutyAssignment,
  permanent = false,
  now = Date.now(),
): ShiftRosterState {
  if (permanent) {
    return {
      ...state,
      personnel: state.personnel.map((p) => (p.id === personId ? { ...p, defaultAssignment: assignment, updatedAt: now } : p)),
    };
  }
  const filtered = state.dailyOverrides.filter((o) => !(o.date === date && o.personId === personId));
  return {
    ...state,
    dailyOverrides: [...filtered, { date, personId, assignment, updatedAt: now }],
  };
}

export function rosterForDate(state: ShiftRosterState, date: string) {
  return state.personnel
    .filter((p) => p.permanentMember)
    .map((p) => {
      const ov = state.dailyOverrides.find((o) => o.date === date && o.personId === p.id);
      return {
        person: p,
        assignment: ov ? ov.assignment : p.defaultAssignment,
        temporaryToday: !!ov,
      };
    });
}
