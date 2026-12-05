import { requireOptionalNativeModule } from 'expo';

type Native = {
  consumePendingIntent(): string | null;
  startMeetingActivity(startedMs: number): Promise<boolean>;
  updateMeetingActivity(paused: boolean, pausedSeconds: number, status: string): Promise<void>;
  endMeetingActivity(): Promise<void>;
  // Android only:
  startListeningService?(text: string): boolean;
  stopListeningService?(): boolean;
  listeningServiceState?(): { running: boolean; error: string | null };
  // iPhone only (file search):
  pickFolder?(): Promise<{ id: string; name: string } | null>;
  listFolders?(): { id: string; name: string; ok: boolean; error?: string }[];
  removeFolder?(id: string): boolean;
  walkFolder?(id: string, maxFiles: number): Promise<{ ok: boolean; error?: string; files: { rel: string; uri: string; size: number; mtime: number }[] }>;
  extractText?(id: string, rel: string, maxChars: number, ocr: boolean): Promise<{ ok: boolean; text: string; method: string; error?: string }>;
  openFile?(id: string, rel: string): Promise<boolean>;
};
/** null in builds without the native part. iPhone and Android implement different parts (see the optional methods). */
export const AliceNative = requireOptionalNativeModule<Native>('AliceNative');
