import { requireOptionalNativeModule } from 'expo';

type PlayResult = { found: boolean; kind?: string; count?: number; title?: string; artist?: string; reason?: string; playlistName?: string; matches?: string[] };
type Native = {
  authorize(): Promise<boolean>;
  play(kind: string, term: string, shuffle: boolean): Promise<PlayResult>;
  listPlaylists?(): Promise<{authorized:boolean;playlists:{name:string;count:number}[];total:number}>;
  control(command: string): Promise<boolean>;
  nowPlaying(): Promise<{ state: string; title: string; artist: string; album: string }>;
};
/** null when the native part isn't in this build (e.g. Expo Go). */
export const AliceMusic = requireOptionalNativeModule<Native>('AliceMusic');
