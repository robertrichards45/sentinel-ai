import test from 'node:test';
import assert from 'node:assert/strict';
import { paletteFor, customPalette, actionOrder, moveAction, HOME_ACTIONS } from '../src/themeCore';

test('palettes: known ids, safe fallback, custom color', () => {
  assert.equal(paletteFor('emerald').primary, '#2FD39A');
  assert.equal(paletteFor('nope').id, 'violet');
  assert.equal(customPalette('#ff0000')!.secondary, '#ff7373');
  assert.equal(customPalette('red'), null);
});
test('home actions: saved order kept, new ones appended, hidden removed, moves bounded', () => {
  const o = actionOrder(['library', 'bogus', 'roster', 'library'], ['media']);
  assert.deepEqual(o.slice(0, 2), ['library', 'roster']);
  assert.ok(!o.includes('media' as any)); assert.equal(o.length, HOME_ACTIONS.length - 1);
  assert.deepEqual(moveAction(['a', 'b', 'c'], 'c', -1), ['a', 'c', 'b']);
  assert.deepEqual(moveAction(['a', 'b'], 'a', -1), ['a', 'b']);
});
