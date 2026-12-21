import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  EMPTY,
  MAX_HISTORY,
  addTurn,
  memoryPrompt,
  validateMemory,
} from '../src/memoryCore';
import { AdaptiveBargeInDetector } from '../src/liveCore';

test('addTurn consolidates evicted conversation turns into persistent summaries and surfaces them in memoryPrompt', () => {
  let state = EMPTY;
  const base = Date.now() - 86_400_000;
  state = addTurn(state, 'user', 'Remember that the Fultz briefing is in Room 204.', base);
  state = addTurn(state, 'assistant', 'Got it.', base + 1000);
  for (let i = 0; i < MAX_HISTORY; i++) {
    state = addTurn(state, 'user', `Routine turn number ${i}`, base + (i + 2) * 1000);
  }
  assert.equal(state.history.length, MAX_HISTORY);
  assert.ok((state.summaries?.length ?? 0) >= 1);
  const prompt = memoryPrompt(state, new Date(), 'Where is the Fultz briefing?');
  assert.match(prompt, /Fultz briefing/);
  assert.match(prompt, /Past conversation summaries/);
});

test('validateMemory preserves backward compatibility with legacy memory.json without summaries', () => {
  const legacy = validateMemory({ facts: [], history: [], notes: [] });
  assert.deepEqual(legacy.facts, []);
});

test('syncClient does not pass rf.updatedAt as expectedRevision to memory.remember', () => {
  const src = readFileSync(join(__dirname, '..', 'src', 'syncClient.ts'), 'utf8');
  assert.ok(!/memory\.remember\(rf\.text,\s*rf\.updatedAt\)/.test(src));
  assert.match(src, /memory\.remember\(rf\.text\)/);
});

test('AdaptiveBargeInDetector resists steady ambient noise & brief coughs, interrupts on sustained speech', () => {
  const detector = new AdaptiveBargeInDetector(0.042, 2.6, 160);
  // 1. Adapt to steady vehicle/TV background noise (~0.025 RMS) while idle
  for (let i = 0; i < 40; i++) {
    assert.equal(detector.process(0.025, 80, false, i * 80), 'ignore');
  }
  assert.ok(detector.currentNoiseFloor > 0.015);

  // 2. While speaking, steady ambient noise at 0.035 RMS must NOT interrupt
  for (let i = 0; i < 10; i++) {
    assert.equal(detector.process(0.035, 80, true, 5000 + i * 80), 'ignore');
  }

  // 3. Single brief cough/click spike (80ms) must NOT trigger interrupt
  assert.equal(detector.process(0.09, 80, true, 6000), 'duck');
  assert.equal(detector.process(0.02, 80, true, 6080), 'ignore');

  // 4. Sustained intentional owner speech (2 frames = 160ms at 0.09 RMS) MUST interrupt immediately
  assert.equal(detector.process(0.09, 80, true, 7000), 'duck');
  assert.equal(detector.process(0.09, 80, true, 7080), 'interrupt');
});
