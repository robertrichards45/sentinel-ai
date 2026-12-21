import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultCalendarConfig, assignRoleCalendar, planCalendarQuery } from '../src/calendarDefaultsCore';

test('calendarDefaultsCore selects roles automatically, avoids unnecessary prompts, and separates missing roster from empty roster', () => {
  let cfg = defaultCalendarConfig();
  cfg = assignRoleCalendar(cfg, 'personal', 'cal-personal', true);
  cfg = assignRoleCalendar(cfg, 'family', 'cal-family');
  cfg = assignRoleCalendar(cfg, 'work', 'cal-work');
  cfg = assignRoleCalendar(cfg, 'roster', 'roster-richards');
  cfg = { ...cfg, lastSyncedAt: 1_000_000 };

  // "Open my calendar" never asks which app or calendar
  const openPlan = planCalendarQuery(cfg, 'Alice, open my calendar', { now: 1_005_000 });
  assert.equal(openPlan.intent, 'open_calendar');
  assert.equal(openPlan.needsClarification, false);
  assert.equal(openPlan.isStale, false);

  // "Who is working with me tonight?" consults roster + work
  const rosterPlan = planCalendarQuery(cfg, 'Who is working with me tonight?', {
    now: 1_005_000,
    rosterLoaded: false,
  });
  assert.equal(rosterPlan.intent, 'roster_personnel');
  assert.deepEqual(rosterPlan.rolesToConsult, ['roster', 'work']);
  assert.equal(rosterPlan.rosterAvailability, 'missing_source');

  // Confirmed empty vs missing
  const emptyRoster = planCalendarQuery(cfg, 'Who is working tonight?', {
    now: 1_005_000,
    rosterLoaded: true,
    rosterEntryCount: 0,
  });
  assert.equal(emptyRoster.rosterAvailability, 'confirmed_empty');

  // Stale detection after 30 min
  const stalePlan = planCalendarQuery(cfg, 'Am I available Friday?', { now: 1_000_000 + 45 * 60_000 });
  assert.equal(stalePlan.isStale, true);
  assert.ok(stalePlan.rolesToConsult.includes('family'));
});
