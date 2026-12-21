/**
 * Pure diagnostic, status-classification, and result-formatting helpers for remote PC file search.
 * Zero React Native / Expo imports so all invariants run directly under Node test runners.
 */

import { classifyDeviceState, type DeviceConnectionState, type RemoteFileItem } from './remoteFilesCore';
import { classifyReconnectState, type ConnectionHealthState } from './reliabilityCore';

export interface DesktopDeviceInfo {
  id: string;
  name?: string;
  version?: string;
  online?: boolean;
  locked?: boolean;
  sleeping?: boolean;
  revoked?: boolean;
  lastHeartbeatAt?: number | null;
  lastOpAt?: number | null;
}

export interface DeviceDiagnosis {
  canSearch: boolean;
  state: DeviceConnectionState | 'backend_unreachable' | 'no_device';
  health: ConnectionHealthState;
  deviceName: string;
  version: string | null;
  lastHeartbeatAt: number | null;
  reason: string;
  guidance: string;
}

export function diagnoseDeviceAvailability(
  devices: DesktopDeviceInfo[] | null | undefined,
  backendOk: boolean,
  now = Date.now(),
): DeviceDiagnosis {
  if (!backendOk) {
    return {
      canSearch: false,
      state: 'backend_unreachable',
      health: classifyReconnectState(1, false),
      deviceName: 'Windows PC',
      version: null,
      lastHeartbeatAt: null,
      reason: 'Alice cannot reach the backend server right now.',
      guidance: 'Check your internet connection and try again in a moment.',
    };
  }
  if (!Array.isArray(devices) || devices.length === 0) {
    return {
      canSearch: false,
      state: 'no_device',
      health: classifyReconnectState(1, true),
      deviceName: 'Windows PC',
      version: null,
      lastHeartbeatAt: null,
      reason: 'No paired Windows PC companion is currently connected to the server.',
      guidance: 'Make sure Alice for Windows is running and paired in Settings → Desktop Alice.',
    };
  }
  const d = devices[0];
  const deviceName = d.name || 'Windows PC';
  const version = d.version || null;
  const lastHeartbeatAt = d.lastHeartbeatAt ?? null;
  const state = classifyDeviceState(
    {
      online: d.online,
      locked: d.locked,
      sleeping: d.sleeping,
      revoked: d.revoked,
      lastHeartbeatAt,
    },
    now,
  );

  if (state === 'online_available' || state === 'locked_background_only') {
    return {
      canSearch: true,
      state,
      health: classifyReconnectState(0, true),
      deviceName,
      version,
      lastHeartbeatAt,
      reason: state === 'locked_background_only'
        ? `${deviceName} is locked, with background file access available.`
        : `${deviceName} is online and companion is connected.`,
      guidance: '',
    };
  }

  if (state === 'authorization_required') {
    return {
      canSearch: false,
      state,
      health: classifyReconnectState(1, true),
      deviceName,
      version,
      lastHeartbeatAt,
      reason: `${deviceName} requires re-authorization (device token revoked or expired).`,
      guidance: 'Re-pair your computer in Settings → Desktop Alice.',
    };
  }

  if (state === 'sleeping') {
    return {
      canSearch: false,
      state,
      health: classifyReconnectState(0, false),
      deviceName,
      version,
      lastHeartbeatAt,
      reason: `${deviceName} reported it is going to sleep.`,
      guidance: 'Wake the computer to search its files.',
    };
  }

  const ageMin = lastHeartbeatAt ? Math.max(1, Math.round((now - lastHeartbeatAt) / 60000)) : null;
  const ageNote = ageMin !== null ? ` Last heartbeat was ${ageMin} minute${ageMin === 1 ? '' : 's'} ago.` : '';
  return {
    canSearch: false,
    state,
    health: classifyReconnectState(state === 'reconnecting' ? 1 : 0, state === 'reconnecting'),
    deviceName,
    version,
    lastHeartbeatAt,
    reason: state === 'reconnecting'
      ? `${deviceName} companion is temporarily reconnecting.${ageNote}`
      : `${deviceName} companion is disconnected or offline.${ageNote}`,
    guidance: 'Check that Alice for Windows is running and connected to the internet on that PC.',
  };
}

export interface SearchMatchItem extends RemoteFileItem {
  matchType?: 'name' | 'content' | 'both';
  snippet?: string;
}

export interface SearchResponsePayload {
  ok?: boolean;
  error?: string;
  items?: SearchMatchItem[];
  scannedCount?: number;
  skippedDirs?: { path: string; code: string }[];
  truncated?: boolean;
}

export function formatPcFileSearchResult(query: string, res: SearchResponsePayload | null | undefined): string {
  const q = String(query || '').trim();
  if (!res) {
    return 'Your Windows companion did not return a search result.';
  }
  if (!res.ok) {
    const err = String(res.error || 'Unknown error');
    if (/denied|EACCES|EPERM|outside authorized/i.test(err)) {
      return `File search permission denied on your PC: ${err}`;
    }
    return `PC file search failed: ${err}`;
  }
  const items = Array.isArray(res.items) ? res.items : [];
  if (items.length === 0) {
    const scanned = typeof res.scannedCount === 'number' ? ` (${res.scannedCount} files scanned)` : '';
    const deniedNote = Array.isArray(res.skippedDirs) && res.skippedDirs.length > 0
      ? ` Note: ${res.skippedDirs.length} folder(s) were skipped due to permissions.`
      : '';
    return `I searched your PC's authorized folders${scanned} and found no files matching "${q}".${deniedNote}`;
  }
  const lines = items.slice(0, 8).map((it) => {
    const how = it.matchType === 'content' ? ' [content match]' : it.matchType === 'both' ? ' [name & content]' : '';
    const snip = it.snippet ? ` — "${it.snippet.slice(0, 90)}"` : '';
    return `• ${it.name}${how} (${it.path})${snip}`;
  });
  const more = items.length > 8 ? `\n(${items.length - 8} more match${items.length - 8 === 1 ? '' : 'es'} in Files.)` : '';
  return `Found ${items.length} file${items.length === 1 ? '' : 's'} matching "${q}" on your PC:\n${lines.join('\n')}${more}`;
}
