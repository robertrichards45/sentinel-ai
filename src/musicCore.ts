/** Understanding music requests (pure, unit-tested). */
export const KINDS = ['song', 'artist', 'album', 'playlist', 'library', 'favorites', 'any'] as const;
export type MusicKind = (typeof KINDS)[number];

/** "my workout playlist" -> playlist "workout"; "the album Thriller" -> album "Thriller". */
export function parseMusicRequest(q: string): { kind: MusicKind; term: string; shuffle: boolean } {
  let t = q.trim().replace(/^(play|put on)\s+/i, '');
  const shuffle = /\b(shuffle|shuffled|on shuffle|mix)\b/i.test(t);
  const plain = t.replace(/\b(on shuffle|shuffled|shuffle|please|for me|music app|apple music|in apple music)\b/gi, ' ').replace(/[.!?]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  // Your whole library ("my songs", "my music"), and favourites ("liked songs" is Spotify's name; Apple
  // Music calls it Favorite Songs).
  if (/^(my |all my |all of my )?(songs|music|library|music library|own music|stuff)$/.test(plain)) return { kind: 'library', term: 'your library', shuffle: true };
  if (/^(my )?(liked|loved|favou?rite|favou?rites|hearted)( songs| tracks| music)?$/.test(plain)) return { kind: 'favorites', term: 'Favorite Songs', shuffle };
  t = t.replace(/\b(on shuffle|shuffled|shuffle)\b/gi, '').replace(/\b(some|any|a few songs by|songs by|music by|my|the)\b/gi, ' ').replace(/\s+/g, ' ').trim();
  let kind: MusicKind = 'any';
  let m = t.match(/^(.*?)\s+playlist$/i) || t.match(/^playlist\s+(.*)$/i);
  if (m) { kind = 'playlist'; t = m[1]; }
  else if ((m = t.match(/^album\s+(.*)$/i) || t.match(/^(.*?)\s+album$/i))) { kind = 'album'; t = m[1]; }
  else if ((m = t.match(/^song\s+(.*)$/i) || t.match(/^(.*?)\s+song$/i))) { kind = 'song'; t = m[1]; }
  else if ((m = t.match(/^artist\s+(.*)$/i))) { kind = 'artist'; t = m[1]; }
  return { kind, term: t.trim(), shuffle: shuffle || kind === 'artist' };
}

