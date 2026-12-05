import { requireOptionalNativeModule } from 'expo';

type Native = {
  consumePendingIntent(): string | null;
  startMeetingActivity(startedMs: number): Promise<boolean>;
  updateMeetingActivity(paused: boolean, pausedSeconds: number, status: string): Promise<void>;
  endMeetingActivity(): Promise<void>;
};
/** null on Android and in builds without the native part. */
export const AliceNative = requireOptionalNativeModule<Native>('AliceNative');
