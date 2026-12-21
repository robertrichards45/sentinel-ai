/**
 * Deterministic Universal Search across meetings, assignments, notes, and recall contacts.
 * Zero AI tokens consumed; emits a visual ConversationalCard with real matches.
 */
import { universalSearch, type SearchDocument, type SearchScope } from './universalSearchCore';
import { pushConversationalCard } from './conversationalCardsCore';
import { listMeetings } from './meetingNotes';
import { assignments } from './assignments';
import { memory } from './memory';
import { getSettings } from './settings';
import { isolated } from './contextScopeCore';

export async function searchEverything(query: string, scopes?: SearchScope[]): Promise<string> {
  const q = String(query || '').trim();
  if (!q) return 'What would you like me to search for across your meetings, assignments, and notes?';

  const s = getSettings();
  const isIso = isolated(s) || s.privacyMode;
  const corpus: SearchDocument[] = [];

  try {
    const mtgs = await listMeetings();
    for (const m of mtgs) {
      corpus.push({
        id: `mtg:${m.id}`,
        scope: 'meeting',
        title: m.title,
        body: [m.summary || '', m.transcript || ''].join(' ').slice(0, 4000),
        sourceRef: `meeting:${m.id}`,
        updatedAt: m.ended ?? m.started,
      });
    }
  } catch {}

  try {
    const list = await assignments.list();
    for (const a of list) {
      corpus.push({
        id: `task:${a.id}`,
        scope: 'task',
        title: a.title,
        body: [a.status, a.nextStep || '', a.due || ''].join(' '),
        sourceRef: `assignment:${a.id}`,
        updatedAt: a.updated ?? Date.now(),
      });
    }
  } catch {}

  if (!isIso && s.memoryEnabled) {
    try {
      for (const f of memory.get().facts ?? []) {
        const text = typeof f === 'string' ? f : f.text;
        corpus.push({
          id: `fact:${text.slice(0, 24)}`,
          scope: 'note',
          title: 'Saved memory',
          body: text,
          sourceRef: 'memory:fact',
          updatedAt: Date.now(),
          privateRecord: true,
        });
      }
    } catch {}
  }

  const hits = universalSearch(corpus, q, { scopes, isolatedMode: isIso, limit: 15 });
  if (!hits.length) {
    return `I searched your meetings, assignments, and saved notes and found nothing matching "${q}".`;
  }

  pushConversationalCard({
    id: `search-${Date.now()}`,
    kind: 'search_results',
    title: `Search results for "${q}"`,
    subtitle: `${hits.length} match${hits.length === 1 ? '' : 'es'} across Alice records`,
    badge: 'Universal Search',
    columns: ['Type', 'Title', 'Details'],
    rows: hits.slice(0, 8).map((h) => ({
      id: h.id,
      cells: [h.scope, h.title, h.body.slice(0, 90)],
      badge: h.scope,
    })),
  });

  return `Found ${hits.length} match${hits.length === 1 ? '' : 'es'} for "${q}":\n` +
    hits.slice(0, 6).map((h, i) => `${i + 1}. [${h.scope}] ${h.title}: ${h.body.slice(0, 90)}`).join('\n');
}
