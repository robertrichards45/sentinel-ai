/** Understanding music requests (pure, unit-tested). */
export const KINDS = ['song', 'artist', 'album', 'playlist', 'any'] as const;
export type MusicKind = (typeof KINDS)[number];

export function parseMusicRequest(q: string): { kind: MusicKind; term: string; shuffle: boolean } {
  let t=q.trim().replace(/^(?:please\s+)?(?:play|put on)\s+/i,'');
  let shuffle=false;
  if(/^shuffle\s+/i.test(t)){shuffle=true;t=t.replace(/^shuffle\s+/i,'');}
  if(/\s+(?:on shuffle|shuffled)$/i.test(t)){shuffle=true;t=t.replace(/\s+(?:on shuffle|shuffled)$/i,'');}
  t=t.replace(/\s+(?:from|in|on)\s+(?:my\s+)?Apple Music[.!?]?$/i,'').trim();
  let kind:MusicKind='any';
  let m=t.match(/^(?:my\s+|the\s+)?playlist\s+(?:(?:called|named)\s+)?(.+)$/i);
  if(m){kind='playlist';t=m[1];}
  else if((m=t.match(/^(.*?)\s+playlist$/i))){kind='playlist';t=m[1].replace(/^my\s+/i,'');}
  else if((m=t.match(/^(?:the\s+)?album\s+(.+)$/i)||t.match(/^(.*?)\s+album$/i))){kind='album';t=m[1];}
  else if((m=t.match(/^(?:the\s+)?song\s+(.+)$/i)||t.match(/^(.*?)\s+song$/i))){kind='song';t=m[1];}
  else if((m=t.match(/^(?:artist|a few songs by|songs by|music by)\s+(.+)$/i))){kind='artist';t=m[1];}
  else {t=t.replace(/^(?:some|any|my)\s+/i,'');}
  t=t.trim().replace(/^["“](.+)["”]$/,'$1').replace(/^'(.+)'$/,'$1').trim();
  return {kind,term:t,shuffle:shuffle||kind==='artist'};
}

/** What the Music player reports right now (from AliceMusic.nowPlaying). */
export type PlayerState = { state: string; title: string; artist: string; album: string };

/**
 * Whether the player's state after a command shows the command took effect. null means nowPlaying can't show it
 * (shuffle, repeat), so the caller reports the command without claiming a confirmed result.
 */
export function controlConfirmed(command: string, before: PlayerState | null, after: PlayerState | null): boolean | null {
  if (['shuffle_on', 'shuffle_off', 'repeat_on', 'repeat_off'].includes(command)) return null;
  if (!after) return false;
  switch (command) {
    case 'pause': case 'stop': return after.state !== 'playing';
    case 'resume': case 'restart': return after.state === 'playing';
    // Skipping past the last song stops the player; going back early in a song may restart the same one.
    case 'next': return !!before && (!sameTrack(after, before) || after.state !== before.state);
    case 'previous': return after.state === 'playing' || (!!before && !sameTrack(after, before));
    default: return null;
  }
}

/** Same song: title, artist and album all match (a live and a studio version share a title). */
const sameTrack = (a: PlayerState, b: PlayerState) => a.title === b.title && a.artist === b.artist && a.album === b.album;

/** Playback started when the player is playing something. */
export const playbackConfirmed = (after: PlayerState | null) => !!after && after.state === 'playing' && !!after.title;
