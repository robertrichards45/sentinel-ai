/** Safe iOS Live Activities & Dynamic Island controller (graceful no-op on Android, Expo Go, or iOS < 16.2). */
import { Platform } from 'react-native';
import { AliceLiveActivity } from '../modules/alice-live-activity';
import {
  buildLiveActivityPayload,
  pcTaskLiveActivity,
  meetingLiveActivity,
  leaveByLiveActivity,
  type LiveActivityPayload,
  type LiveActivityStatus,
} from './liveActivityCore';

export async function liveActivitiesSupported(): Promise<boolean> {
  if (Platform.OS !== 'ios' || !AliceLiveActivity) return false;
  try { return await AliceLiveActivity.isSupported(); } catch { return false; }
}

export async function startLiveActivity(payload: LiveActivityPayload): Promise<boolean> {
  if (Platform.OS !== 'ios' || !AliceLiveActivity) return false;
  try {
    return await AliceLiveActivity.start(
      payload.id,
      payload.kind,
      payload.title,
      payload.detail,
      payload.progress,
      payload.status,
    );
  } catch { return false; }
}

export async function updateLiveActivity(payload: LiveActivityPayload): Promise<boolean> {
  if (Platform.OS !== 'ios' || !AliceLiveActivity) return false;
  try {
    return await AliceLiveActivity.update(
      payload.id,
      payload.title,
      payload.detail,
      payload.progress,
      payload.status,
    );
  } catch { return false; }
}

export async function endLiveActivity(id: string, detail: string, status: LiveActivityStatus = 'done'): Promise<boolean> {
  if (Platform.OS !== 'ios' || !AliceLiveActivity) return false;
  try { return await AliceLiveActivity.end(id, detail, status); } catch { return false; }
}

export async function endAllLiveActivities(): Promise<boolean> {
  if (Platform.OS !== 'ios' || !AliceLiveActivity) return false;
  try { return await AliceLiveActivity.endAll(); } catch { return false; }
}

export { buildLiveActivityPayload, pcTaskLiveActivity, meetingLiveActivity, leaveByLiveActivity };
