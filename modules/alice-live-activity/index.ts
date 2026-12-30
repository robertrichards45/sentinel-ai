import { requireOptionalNativeModule } from 'expo';

export type LiveActivityKind = 'pc_task' | 'meeting' | 'leave_by';
export type LiveActivityStatus = 'running' | 'paused' | 'done' | 'failed' | 'stopped';

export type NativeLiveActivityModule = {
  isSupported(): Promise<boolean>;
  start(id: string, kind: LiveActivityKind, title: string, detail: string, progress: number, status: LiveActivityStatus): Promise<boolean>;
  update(id: string, title: string, detail: string, progress: number, status: LiveActivityStatus): Promise<boolean>;
  end(id: string, detail: string, status: LiveActivityStatus): Promise<boolean>;
  endAll(): Promise<boolean>;
};

/** null on Android, Expo Go, or older native iOS builds without ActivityKit module. */
export const AliceLiveActivity = requireOptionalNativeModule<NativeLiveActivityModule>('AliceLiveActivity');
