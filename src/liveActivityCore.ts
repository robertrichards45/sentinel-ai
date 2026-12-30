/** Pure iOS Live Activities & Dynamic Island payload builder (zero React Native/Expo imports, unit-tested). */
export type LiveActivityKind = 'pc_task' | 'meeting' | 'leave_by';
export type LiveActivityStatus = 'running' | 'paused' | 'done' | 'failed' | 'stopped';

export type LiveActivityPayload = {
  id: string;
  kind: LiveActivityKind;
  title: string;
  detail: string;
  progress: number;
  status: LiveActivityStatus;
};

const clean = (s: unknown, max: number, fallback = '') =>
  String(s ?? '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, max) || fallback;

export function clampProgress(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, Math.round(n * 100) / 100));
}

export function buildLiveActivityPayload(input: {
  id: string;
  kind: LiveActivityKind;
  title: string;
  detail?: string;
  progress?: number;
  status?: LiveActivityStatus;
}): LiveActivityPayload {
  const status: LiveActivityStatus =
    input.status && ['running', 'paused', 'done', 'failed', 'stopped'].includes(input.status)
      ? input.status
      : 'running';
  return {
    id: clean(input.id, 64, 'alice-live'),
    kind: input.kind,
    title: clean(input.title, 72, 'Alice is working'),
    detail: clean(input.detail, 110, status === 'done' ? 'Completed.' : 'In progress…'),
    progress: status === 'done' ? 1 : clampProgress(input.progress ?? 0.25),
    status,
  };
}

export function pcTaskLiveActivity(goal: string, status: LiveActivityStatus = 'running', summary = '', progress?: number): LiveActivityPayload {
  const id = 'pc-' + clean(goal, 40, 'task').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
  const autoProgress = status === 'done' ? 1 : status === 'running' ? (progress ?? 0.35) : (progress ?? 0.5);
  return buildLiveActivityPayload({
    id,
    kind: 'pc_task',
    title: clean(goal, 72, 'Computer background task'),
    detail: clean(summary, 110, status === 'running' ? 'Running on your paired PC…' : status === 'done' ? 'Finished on your PC.' : 'Stopped.'),
    progress: autoProgress,
    status,
  });
}

export function meetingLiveActivity(title: string, elapsedMin: number, paused = false): LiveActivityPayload {
  const mins = Math.max(0, Math.round(elapsedMin));
  return buildLiveActivityPayload({
    id: 'meeting-active',
    kind: 'meeting',
    title: clean(title, 72, 'Meeting recording'),
    detail: paused ? `Paused at ${mins} min` : `Recording · ${mins} min elapsed`,
    progress: Math.min(0.95, mins / 60),
    status: paused ? 'paused' : 'running',
  });
}

export function leaveByLiveActivity(eventTitle: string, minutesUntilLeave: number, driveMins?: number): LiveActivityPayload {
  const mins = Math.max(0, Math.round(minutesUntilLeave));
  const detail = driveMins ? `Leave in ${mins} min (${Math.round(driveMins)} min drive)` : `Leave in ${mins} min`;
  return buildLiveActivityPayload({
    id: 'leave-by-' + clean(eventTitle, 24, 'event').toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    kind: 'leave_by',
    title: clean(eventTitle, 72, 'Upcoming event'),
    detail,
    progress: Math.max(0.05, Math.min(1, 1 - mins / 60)),
    status: mins <= 0 ? 'done' : 'running',
  });
}
