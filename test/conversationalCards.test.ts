import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterCardRows,
  onConversationalCard,
  pushConversationalCard,
  recentConversationalCards,
  validateConversationalCard,
} from '../src/conversationalCardsCore';
import { universalSearch } from '../src/universalSearchCore';
import { validateAction } from '../src/intents';

test('validateConversationalCard accepts valid roster card and rejects invalid kinds/actions', () => {
  assert.equal(validateConversationalCard({ kind: 'unknown_html', title: '<script>' }), null);
  assert.equal(validateConversationalCard({ kind: 'roster', title: '   ' }), null);

  const card = validateConversationalCard({
    kind: 'roster',
    title: 'Night Shift Roster',
    columns: ['Name', 'Post'],
    rows: [
      { id: '1', cells: ['Officer Fultz', 'Desk'], actions: [{ label: 'Call', actionType: 'call', payload: { who: 'Fultz' } }, { label: 'Bad', actionType: 'eval_js' }] },
      { id: '2', cells: ['Officer Clark', 'Patrol'] },
    ],
  });
  assert.ok(card);
  assert.equal(card.rows?.length, 2);
  assert.equal(card.rows?.[0].actions?.length, 1);
  assert.equal(card.rows?.[0].actions?.[0].actionType, 'call');
});

test('pushConversationalCard notifies listeners and filterCardRows filters case-insensitively', () => {
  const seen: string[] = [];
  const off = onConversationalCard((c) => seen.push(c.id));
  const pushed = pushConversationalCard({
    id: 'test-card-1',
    kind: 'search_results',
    title: 'Search Results',
    rows: [
      { id: 'a', cells: ['Fultz_Roster.txt', 'Documents'], badge: 'file' },
      { id: 'b', cells: ['Budget.xlsx', 'Downloads'], badge: 'file' },
    ],
  });
  off();
  assert.ok(pushed);
  assert.ok(seen.includes('test-card-1'));
  assert.ok(recentConversationalCards().some((c) => c.id === 'test-card-1'));
  const filtered = filterCardRows(pushed.rows ?? [], 'fultz');
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'a');
});

test('universalSearch respects isolatedMode and ranks title matches higher', () => {
  const corpus = [
    { id: '1', scope: 'meeting' as const, title: 'Fultz Briefing', body: 'Shift updates', sourceRef: 'm1', updatedAt: 100 },
    { id: '2', scope: 'note' as const, title: 'Private Note', body: 'Fultz phone', sourceRef: 'n1', updatedAt: 200, privateRecord: true },
  ];
  const normal = universalSearch(corpus, 'Fultz', { isolatedMode: false });
  assert.equal(normal.length, 2);
  assert.equal(normal[0].id, '1');

  const isolated = universalSearch(corpus, 'Fultz', { isolatedMode: true });
  assert.equal(isolated.length, 1);
  assert.equal(isolated[0].id, '1');
});

test('validateAction handles command_center and universal_search', () => {
  assert.deepEqual(validateAction({ type: 'command_center' }, []), { type: 'command_center' });
  assert.deepEqual(validateAction({ type: 'universal_search', query: 'Fultz' }, []), { type: 'universal_search', query: 'Fultz' });
  assert.equal(validateAction({ type: 'universal_search', query: '  ' }, []), null);
});
