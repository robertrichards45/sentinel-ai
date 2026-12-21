import test from 'node:test';
import assert from 'node:assert/strict';
import { universalSearch, type SearchDocument } from '../src/universalSearchCore';

test('universalSearch indexes deterministically across scopes and respects isolated mode', () => {
  const corpus: SearchDocument[] = [
    { id: '1', scope: 'personnel', title: 'Sgt. Fultz', body: 'Patrol assignment MCLB Albany', sourceRef: 'roster:p-fultz', updatedAt: 100, privateRecord: true },
    { id: '2', scope: 'form', title: 'Detained Subject Form', body: 'Reusable official template', sourceRef: 'form:tpl-detained', updatedAt: 200, privateRecord: false },
    { id: '3', scope: 'meeting', title: 'Operations Briefing', body: 'Discussed training and Fultz patrol schedule', sourceRef: 'mtg:m1', updatedAt: 300, privateRecord: true },
  ];

  const allHits = universalSearch(corpus, 'Fultz');
  assert.equal(allHits.length, 2);
  assert.equal(allHits[0].id, '1'); // title match ranks higher

  const isolatedHits = universalSearch(corpus, 'Fultz', { isolatedMode: true });
  assert.equal(isolatedHits.length, 0);

  const formHits = universalSearch(corpus, 'Detained', { scopes: ['form'] });
  assert.equal(formHits.length, 1);
  assert.equal(formHits[0].sourceRef, 'form:tpl-detained');
});
