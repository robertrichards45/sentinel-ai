/** Pure Synchronized Personal Workspaces core (Section 2, 10, 12, 43).
 *  Provides stable IDs, revision history, undo, soft-delete/restore, and bidirectional merge. */

export type WorkspaceKind =
  | 'shift_roster'
  | 'personnel_directory'
  | 'work_schedule'
  | 'contact_list'
  | 'assignment'
  | 'checklist'
  | 'project'
  | 'personal_schedule'
  | 'task_list'
  | 'note'
  | 'custom_list'
  | 'custom_table';

export type WorkspaceRevision = {
  revision: number;
  updatedAt: number;
  device: string;
  data: unknown;
};

export type WorkspaceRecord = {
  id: string;
  kind: WorkspaceKind;
  title: string;
  data: unknown;
  revision: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  history: WorkspaceRevision[];
};

export function createWorkspaceRecord(
  kind: WorkspaceKind,
  title: string,
  data: unknown,
  now = Date.now(),
  id?: string,
): WorkspaceRecord {
  const cleanTitle = title.trim();
  if (!cleanTitle) throw Error('Workspace title is required.');
  return {
    id: id ?? `ws-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    kind,
    title: cleanTitle,
    data,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    history: [],
  };
}

export function updateWorkspaceRecord(
  rec: WorkspaceRecord,
  patch: { title?: string; data?: unknown },
  device = 'local',
  now = Date.now(),
): WorkspaceRecord {
  const snap: WorkspaceRevision = {
    revision: rec.revision,
    updatedAt: rec.updatedAt,
    device,
    data: rec.data,
  };
  return {
    ...rec,
    title: patch.title !== undefined ? patch.title.trim() || rec.title : rec.title,
    data: patch.data !== undefined ? patch.data : rec.data,
    revision: rec.revision + 1,
    updatedAt: now,
    history: [snap, ...rec.history].slice(0, 25),
  };
}

export function undoWorkspaceRecord(rec: WorkspaceRecord, now = Date.now()): WorkspaceRecord {
  if (!rec.history.length) return rec;
  const [prev, ...rest] = rec.history;
  return {
    ...rec,
    data: prev.data,
    revision: rec.revision + 1,
    updatedAt: now,
    history: rest,
  };
}

export function softDeleteWorkspaceRecord(rec: WorkspaceRecord, now = Date.now()): WorkspaceRecord {
  return { ...rec, deletedAt: now, revision: rec.revision + 1, updatedAt: now };
}

export function restoreWorkspaceRecord(rec: WorkspaceRecord, now = Date.now()): WorkspaceRecord {
  return { ...rec, deletedAt: null, revision: rec.revision + 1, updatedAt: now };
}
