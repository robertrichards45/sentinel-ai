/** Pure Remote File Explorer & Device Connection State core. */

export type DeviceConnectionState =
  | 'online_available'
  | 'online_disconnected'
  | 'reconnecting'
  | 'locked_background_only'
  | 'sleeping'
  | 'offline'
  | 'authorization_required'
  | 'maintenance'
  | 'unknown';

export type RemoteDeviceStatus = {
  id: string;
  name: string;
  platform: 'windows' | 'mac' | 'other';
  version: string;
  locked: boolean;
  online: boolean;
  lastHeartbeatAt: number | null;
  lastOpAt: number | null;
  state: DeviceConnectionState;
  capabilities: { files: boolean; backgroundTasks: boolean; interactiveControl: boolean };
};

export function classifyDeviceState(
  raw: { online?: boolean; locked?: boolean; sleeping?: boolean; revoked?: boolean; lastHeartbeatAt?: number | null },
  now = Date.now(),
  staleMs = 90_000,
): DeviceConnectionState {
  if (raw.revoked) return 'authorization_required';
  if (raw.sleeping) return 'sleeping';
  if (!raw.lastHeartbeatAt) return 'unknown';
  const age = now - raw.lastHeartbeatAt;
  if (!raw.online || age > staleMs) return age < staleMs * 3 ? 'reconnecting' : 'offline';
  if (raw.locked) return 'locked_background_only';
  return 'online_available';
}

export type RemoteFileItem = {
  name: string;
  path: string;
  isDir: boolean;
  ext: string;
  size: number;
  modifiedAt: number;
};

export type FileSortBy = 'name' | 'size' | 'modified' | 'type';

export function sortAndFilterFiles(
  items: RemoteFileItem[],
  opts: { query?: string; sortBy?: FileSortBy; extFilter?: string } = {},
): RemoteFileItem[] {
  const q = String(opts.query ?? '').trim().toLowerCase();
  const ext = String(opts.extFilter ?? '').trim().toLowerCase();
  const filtered = items.filter((it) => {
    if (q && !it.name.toLowerCase().includes(q)) return false;
    if (ext && !it.isDir && it.ext.toLowerCase() !== ext) return false;
    return true;
  });
  const sortBy = opts.sortBy ?? 'name';
  return [...filtered].sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    if (sortBy === 'modified') return b.modifiedAt - a.modifiedAt;
    if (sortBy === 'size') return b.size - a.size;
    if (sortBy === 'type') return a.ext.localeCompare(b.ext) || a.name.localeCompare(b.name);
    return a.name.localeCompare(b.name);
  });
}

export function breadcrumbsForPath(fullPath: string): { label: string; path: string }[] {
  const norm = String(fullPath ?? '').replace(/\\+$/, '');
  if (!norm) return [];
  const sep = norm.includes('\\') ? '\\' : '/';
  const parts = norm.split(sep).filter(Boolean);
  const out: { label: string; path: string }[] = [];
  let acc = norm.startsWith('/') ? '' : '';
  for (let i = 0; i < parts.length; i++) {
    acc = i === 0 && /^[A-Za-z]:$/.test(parts[0]) ? parts[0] + sep : (acc.endsWith(sep) ? acc : acc + sep) + parts[i];
    out.push({ label: parts[i], path: acc });
  }
  return out;
}
