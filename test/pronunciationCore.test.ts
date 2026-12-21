import test from 'node:test';
import assert from 'node:assert/strict';
import {
  upsertPronunciation,
  applyPronunciationForSpeech,
  normalizeTranscriptNames,
  parseSpellingCorrection,
} from '../src/pronunciationCore';

test('pronunciationCore preserves written spelling while transforming speech and normalizing ASR errors', () => {
  let dict = upsertPronunciation([], {
    written: 'Fultz',
    spokenForm: 'Fults',
    phonetic: 'FUHLTS',
    aliases: ['False'],
    category: 'personnel',
  }, 1000);

  // Speech transform alters spoken form without touching displayed text
  assert.equal(applyPronunciationForSpeech('Sgt. Fultz is on patrol.', dict), 'Sgt. Fults is on patrol.');

  // ASR transcript correction maps "False" -> "Fultz"
  assert.equal(normalizeTranscriptNames('Move False to the desk', dict), 'Move Fultz to the desk');

  // Conversational spelling parsers
  assert.deepEqual(parseSpellingCorrection('His name is Fultz, not False'), { written: 'Fultz', wrongAlias: 'False' });
  assert.deepEqual(parseSpellingCorrection('Spell his name F-U-L-T-Z'), { written: 'Fultz' });

  // Deduplicates on upsert
  dict = upsertPronunciation(dict, {
    written: 'fultz',
    spokenForm: 'Fults',
    aliases: ['Foltz'],
    category: 'personnel',
  }, 2000);
  assert.equal(dict.length, 1);
  assert.deepEqual(dict[0].aliases, ['False', 'Foltz']);
});
