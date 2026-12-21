/** Pure Deterministic Universal Search & Contextual Retrieval core (AL-37 / AL-57).
 *  Zero AI credits consumed for ordinary searches; enforces privacy & isolated boundaries. */

export type SearchScope =
  | 'workspace'
  | 'personnel'
  | 'meeting'
  | 'calendar'
  | 'form'
  | 'document'
  | 'file'
  | 'note'
  | 'task'
  | 'conversation';

export type SearchDocument = {
  id: string;
  scope: SearchScope;
  title: string;
  body: string;
  sourceRef: string;
  updatedAt: number;
  privateRecord?: boolean;
};

export type SearchHit = SearchDocument & { score: number };

export function universalSearch(
  corpus: SearchDocument[],
  query: string,
  opts: { scopes?: SearchScope[]; isolatedMode?: boolean; limit?: number } = {},
): SearchHit[] {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return [];
  const terms = q.split(/\s+/).filter((t) => t.length >= 2);
  if (!terms.length) return [];

  const hits: SearchHit[] = [];
  for (const doc of corpus) {
    if (opts.isolatedMode && doc.privateRecord) continue;
    if (opts.scopes?.length && !opts.scopes.includes(doc.scope)) continue;

    const title = doc.title.toLowerCase();
    const body = doc.body.toLowerCase();
    let score = 0;
    if (title.includes(q)) score += 10;
    if (body.includes(q)) score += 5;
    for (const t of terms) {
      if (title.includes(t)) score += 3;
      if (body.includes(t)) score += 1;
    }
    if (score > 0) hits.push({ ...doc, score });
  }

  hits.sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt);
  return hits.slice(0, Math.max(1, Math.min(100, opts.limit ?? 25)));
}
