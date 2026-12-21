import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCalendarConflicts } from '../src/calendarConflictCore';
import {
  evaluatePersonnelScheduleAddition,
  whoIsOnLeave,
  cancelEmployeeLeave,
  effectivePersonnelAvailability,
  type PersonnelScheduleEntry,
} from '../src/personnelScheduleCore';

test('calendarConflictCore permits overlapping leave for different employees and blocks duplicates', () => {
  const start = new Date('2026-12-21T00:00:00Z');
  const end = new Date('2026-12-22T00:00:00Z');
  const existing = [
    { id: '1', title: 'Clark Leave', startDate: start, endDate: end, allDay: true },
    { id: '2', title: 'Johnson Leave', startDate: start, endDate: end, allDay: true },
  ];

  // Third employee on leave on the same date -> permitted!
  const res3 = evaluateCalendarConflicts(existing, start, end, 'Miller Leave');
  assert.equal(res3.blockers.length, 0);
  assert.equal(res3.permittedOverlaps.length, 2);

  // Exact duplicate -> blocked!
  const dup = evaluateCalendarConflicts(existing, start, end, 'Clark Leave');
  assert.equal(dup.blockers.length, 1);
  assert.equal(dup.blockers[0].reason, 'duplicate');

  // Overlapping timed event with all-day leave -> permitted!
  const timedStart = new Date('2026-12-21T10:00:00Z');
  const timedEnd = new Date('2026-12-21T14:00:00Z');
  const partial = evaluateCalendarConflicts(existing, timedStart, timedEnd, 'Davis Leave');
  assert.equal(partial.blockers.length, 0);

  // Same employee: putting Clark on LEAVE when Clark already has a scheduled SHIFT is PERMITTED!
  const shiftExisting = [{ id: 'sh-1', title: 'Clark Shift', startDate: start, endDate: end }];
  const leaveOverShift = evaluateCalendarConflicts(shiftExisting, start, end, 'Clark Leave');
  assert.equal(leaveOverShift.blockers.length, 0);
  assert.equal(leaveOverShift.permittedOverlaps.length, 1);
  assert.ok(leaveOverShift.warnings.some((w) => w.includes('leave recorded')));
});

test('personnelScheduleCore supports 3 employees on leave, overnight shifts, partial leave, cancellation, and staffing warnings without blocking', () => {
  const dayStart = Date.parse('2026-12-21T00:00:00Z');
  const dayEnd = Date.parse('2026-12-22T00:00:00Z');

  let entries: PersonnelScheduleEntry[] = [
    { id: 's1', employeeId: 'emp-clark', employeeName: 'Clark', kind: 'annual_leave', startMs: dayStart, endMs: dayEnd, allDay: true },
    { id: 's2', employeeId: 'emp-johnson', employeeName: 'Johnson', kind: 'sick_leave', startMs: dayStart, endMs: dayEnd, allDay: true },
  ];

  // 3rd employee on leave triggers staffing warning (5 total - 3 on leave = 2 < min 3), STILL ALLOWED!
  const r3 = evaluatePersonnelScheduleAddition(
    entries,
    { employeeId: 'emp-miller', employeeName: 'Miller', kind: 'annual_leave', startMs: dayStart, endMs: dayEnd, allDay: true },
    { totalShiftRosterCount: 5, minStaffing: 3 },
  );
  assert.equal(r3.allowed, true);
  assert.equal(r3.blocker, null);
  assert.ok(r3.warnings.some((w) => w.includes('Staffing warning')));
  entries.push({ id: 's3', employeeId: 'emp-miller', employeeName: 'Miller', kind: 'annual_leave', startMs: dayStart, endMs: dayEnd, allDay: true });

  // Duplicate leave for Clark -> blocked
  const dupClark = evaluatePersonnelScheduleAddition(
    entries,
    { employeeId: 'emp-clark', employeeName: 'Clark', kind: 'annual_leave', startMs: dayStart, endMs: dayEnd },
  );
  assert.equal(dupClark.allowed, false);

  // Overnight shift + partial 4-hour leave for another officer
  const nightStart = Date.parse('2026-12-21T22:00:00Z');
  const nightEnd = Date.parse('2026-12-22T06:00:00Z');
  const partialEnd = Date.parse('2026-12-22T02:00:00Z');
  entries.push({ id: 's4', employeeId: 'emp-davis', employeeName: 'Davis', kind: 'watch_shift', startMs: nightStart, endMs: nightEnd });
  const partialLeave = evaluatePersonnelScheduleAddition(
    entries,
    { employeeId: 'emp-davis', employeeName: 'Davis', kind: 'comp_time', startMs: nightStart, endMs: partialEnd },
  );
  assert.equal(partialLeave.allowed, true);
  assert.ok(partialLeave.warnings.some((w) => w.includes('scheduled for a shift')));
  entries.push({ id: 's5', employeeId: 'emp-davis', employeeName: 'Davis', kind: 'comp_time', startMs: nightStart, endMs: partialEnd });

  // Query who is on leave & cancel Clark's leave (Clark, Johnson, Miller + Davis partial leave = 4)
  assert.equal(whoIsOnLeave(entries, dayStart, dayEnd).length, 4);
  const availDuring = effectivePersonnelAvailability(entries, [{ id: 'emp-clark', name: 'Clark' }, { id: 'emp-davis', name: 'Davis' }], nightStart, nightEnd);
  assert.equal(availDuring.available.find((a) => a.id === 'emp-davis')?.status, 'partial_leave');

  entries = cancelEmployeeLeave(entries, 'emp-clark', dayStart, dayEnd);
  assert.equal(whoIsOnLeave(entries, dayStart, dayEnd).length, 3);
  const availAfter = effectivePersonnelAvailability(entries, [{ id: 'emp-clark', name: 'Clark' }], dayStart, dayEnd);
  assert.equal(availAfter.workingCount, 1);
});
