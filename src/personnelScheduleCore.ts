/** Pure Personnel-Aware Scheduling & Leave Management core.
 *  Calculates availability per individual employee, permits simultaneous leave for different employees,
 *  and emits staffing warnings without blocking legitimate leave. */

export type LeaveOrScheduleType =
  | 'annual_leave'
  | 'sick_leave'
  | 'military_leave'
  | 'admin_leave'
  | 'comp_time'
  | 'training'
  | 'overtime'
  | 'temp_assignment'
  | 'shift_trade'
  | 'rdo'
  | 'watch_shift';

export type PersonnelScheduleEntry = {
  id: string;
  employeeId: string;
  employeeName: string;
  kind: LeaveOrScheduleType;
  startMs: number;
  endMs: number;
  allDay?: boolean;
  watch?: string;
  notes?: string;
};

export function isLeaveKind(kind: LeaveOrScheduleType): boolean {
  return ['annual_leave', 'sick_leave', 'military_leave', 'admin_leave', 'comp_time', 'rdo'].includes(kind);
}

/** Evaluates adding a new schedule/leave entry:
 *  - Permits overlapping leave for DIFFERENT employees.
 *  - Blocks duplicate leave for the SAME employee on overlapping time.
 *  - Flags same-employee leave vs work shift conflict.
 *  - Generates staffing warning if remaining active personnel drop below minStaffing, WITHOUT blocking leave. */
export function evaluatePersonnelScheduleAddition(
  existing: PersonnelScheduleEntry[],
  candidate: Omit<PersonnelScheduleEntry, 'id'>,
  opts: { totalShiftRosterCount?: number; minStaffing?: number } = {},
): { allowed: boolean; blocker: string | null; warnings: string[] } {
  const warnings: string[] = [];
  if (candidate.endMs <= candidate.startMs) {
    return { allowed: false, blocker: 'End time must be after start time.', warnings };
  }

  const sameEmployeeOverlaps = existing.filter(
    (e) =>
      e.employeeId === candidate.employeeId &&
      candidate.startMs < e.endMs &&
      candidate.endMs > e.startMs,
  );

  for (const ov of sameEmployeeOverlaps) {
    if (isLeaveKind(candidate.kind) && isLeaveKind(ov.kind)) {
      return {
        allowed: false,
        blocker: `${candidate.employeeName} already has ${ov.kind.replace('_', ' ')} recorded during that period.`,
        warnings,
      };
    }
    if (isLeaveKind(candidate.kind) && ov.kind === 'watch_shift') {
      warnings.push(`${candidate.employeeName} is currently scheduled for a shift during this leave; remove or adjust the shift assignment.`);
    }
    if (candidate.kind === 'watch_shift' && isLeaveKind(ov.kind)) {
      return {
        allowed: false,
        blocker: `${candidate.employeeName} is on ${ov.kind.replace('_', ' ')} during that shift.`,
        warnings,
      };
    }
  }

  // Staffing check (warning only, NEVER blocks legitimate leave)
  if (isLeaveKind(candidate.kind) && typeof opts.totalShiftRosterCount === 'number' && typeof opts.minStaffing === 'number') {
    const onLeaveIds = new Set<string>([candidate.employeeId]);
    for (const e of existing) {
      if (isLeaveKind(e.kind) && candidate.startMs < e.endMs && candidate.endMs > e.startMs) {
        onLeaveIds.add(e.employeeId);
      }
    }
    const remaining = Math.max(0, opts.totalShiftRosterCount - onLeaveIds.size);
    if (remaining < opts.minStaffing) {
      warnings.push(`Staffing warning: ${remaining} personnel remaining (minimum ${opts.minStaffing}). Leave was still recorded.`);
    }
  }

  return { allowed: true, blocker: null, warnings };
}

export function whoIsOnLeave(entries: PersonnelScheduleEntry[], atStartMs: number, atEndMs: number): PersonnelScheduleEntry[] {
  return entries.filter((e) => isLeaveKind(e.kind) && atStartMs < e.endMs && atEndMs > e.startMs);
}

export function cancelEmployeeLeave(entries: PersonnelScheduleEntry[], employeeId: string, startMs: number, endMs: number): PersonnelScheduleEntry[] {
  return entries.filter(
    (e) => !(e.employeeId === employeeId && isLeaveKind(e.kind) && startMs < e.endMs && endMs > e.startMs),
  );
}

/** Recalculates individual availability and effective staffing for a shift window without deleting recurring shifts. */
export function effectivePersonnelAvailability(
  entries: PersonnelScheduleEntry[],
  rosterEmployees: { id: string; name: string }[],
  windowStartMs: number,
  windowEndMs: number,
) {
  const available: { id: string; name: string; status: 'working' | 'partial_leave' }[] = [];
  const onLeave: { id: string; name: string; kind: LeaveOrScheduleType }[] = [];

  for (const emp of rosterEmployees) {
    const empLeaves = entries.filter(
      (e) => e.employeeId === emp.id && isLeaveKind(e.kind) && windowStartMs < e.endMs && windowEndMs > e.startMs,
    );
    if (!empLeaves.length) {
      available.push({ id: emp.id, name: emp.name, status: 'working' });
      continue;
    }
    const coversFull = empLeaves.some((l) => l.startMs <= windowStartMs && l.endMs >= windowEndMs);
    if (coversFull) {
      onLeave.push({ id: emp.id, name: emp.name, kind: empLeaves[0].kind });
    } else {
      available.push({ id: emp.id, name: emp.name, status: 'partial_leave' });
    }
  }
  return { available, onLeave, workingCount: available.length };
}
