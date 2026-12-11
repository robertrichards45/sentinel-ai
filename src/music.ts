/**
 * Apple Music control: "play my workout playlist", "play some Drake", "skip", "pause", "what's playing?".
 * Uses the iPhone's own Music player (your library and anything you've added from Apple Music), so it works
 * for every user with no keys. Songs that aren't in your library open in the Music app's search instead.
 */
import { Linking, Platform } from 'react-native';
import { AliceMusic } from '../modules/alice-music';
import { note } from './diary';
import { parseMusicRequest } from './musicCore';
export { parseMusicRequest };

export async function playAppleMusic(query: string): Promise<string | null> {
  if (!AliceMusic) return null; // older build without the music part
  const ok = await AliceMusic.authorize().catch(() => false);
  if (!ok) return 'I need access to your music. In the iPhone Settings app, open Alice and turn on Media & Apple Music.';
  const r = parseMusicRequest(query);
  if (!r.term) return 'What should I play?';
  const res = await AliceMusic.play(r.kind, r.term, r.shuffle).catch(() => ({ found: false, reason: 'native-error' } as Awaited<ReturnType<NonNullable<typeof AliceMusic>['play']>>));
  note('music-play', { found: res.found, kind: res.kind });
  if (res.found && res.kind === 'playlist') return `I requested playback of your ${res.playlistName || r.term} playlist${r.shuffle ? ', shuffled' : ''}${res.count ? ' (' + res.count + ' tracks)' : ''}.`;
  if (res.reason === 'ambiguous-playlist') return `I found multiple matching playlists: ${(res.matches ?? []).join(', ')}. Which exact playlist should I play?`;
  if (res.reason === 'empty-playlist') return `I found ${res.playlistName || r.term}, but Apple Music returned no playable library tracks.`;
  if (res.reason === 'native-error') return 'Apple Music could not complete the request. Try again after checking music access.';
  if (res.reason === 'permission') return 'Apple Music access is not authorized.';
  if (r.kind === 'playlist') return `I could not find your ${r.term} playlist in the music library available to Alice. Check the exact playlist name and that it is saved in your Apple Music library.`;
  if (res.found) return `Playing ${res.kind === 'artist' ? `${res.artist || r.term}${r.shuffle ? ', shuffled' : ''}` : res.kind === 'album' ? `the album ${r.term}` : `${res.title}${res.artist ? ' by ' + res.artist : ''}`}.`;
  await Linking.openURL(`music://music.apple.com/us/search?term=${encodeURIComponent(r.term)}`).catch(() => {});
  return `${r.term} isn't in your library, so I opened it in Apple Music. Tap play, or add it to your library and next time I'll play it straight away.`;
}

export async function listApplePlaylists(): Promise<string> {
  if (!AliceMusic?.listPlaylists) return 'This installed build does not support playlist discovery. Update Alice on your iPhone first.';
  const ok=await AliceMusic.authorize().catch(()=>false);
  if(!ok)return 'Allow Media & Apple Music access for Alice in iPhone Settings.';
  const result=await AliceMusic.listPlaylists().catch(()=>null);
  if(!result)return 'I could not read the Apple Music library. Try again.';
  if(!result.authorized)return 'Apple Music library access is not authorized.';
  if(!result.playlists.length)return 'Apple Music returned no playlists in the library available to Alice. Check Sync Library and that your playlists are saved.';
  const names=result.playlists.slice(0,20).map(p=>p.name+' ('+p.count+' tracks)').join('; ');
  return 'I can see '+result.total+' Apple Music playlists. '+names+(result.total>20?'; showing the first 20. Ask me to play one by name.':'.');
}

export async function musicControl(command: string): Promise<string> {
  if(command==='list_playlists')return listApplePlaylists();
  if (!AliceMusic) return Platform.OS === 'android' ? "On Android, use the music app's own controls or your glasses button for pause and skip. I can start any song for you." : "This version can't control music yet.";
  if (command === 'now_playing') {
    const n = await AliceMusic.nowPlaying().catch(() => null);
    if (!n || !n.title) return 'Nothing is playing in Apple Music right now.';
    return `${n.state === 'playing' ? "That's" : 'Paused on'} ${n.title}${n.artist ? ' by ' + n.artist : ''}${n.album ? `, from ${n.album}` : ''}.`;
  }
  const ok = await AliceMusic.control(command).catch(() => false);
  return ok ? ({ pause: 'Paused.', resume: 'Playing.', next: 'Skipped.', previous: 'Going back.', restart: 'From the top.', shuffle_on: 'Shuffle on.', shuffle_off: 'Shuffle off.', repeat_on: 'Repeat on.', repeat_off: 'Repeat off.', stop: 'Stopped.' } as Record<string, string>)[command] ?? 'Done.' : "I couldn't do that.";
}
