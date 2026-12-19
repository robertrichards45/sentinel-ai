import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceSettingChange } from '../src/settingsVoiceCore';
import { clockTime, clockParts, setClockFormat } from '../src/timeFormat';

test('settings Alice can change by voice, and nothing else', () => {
  assert.deepEqual(voiceSettingChange('clock', 'military time'), { patch: { clockFormat: '24' }, said: 'Switched to military time (24-hour clock).' });
  assert.deepEqual((voiceSettingChange('clock', '12 hour') as any).patch, { clockFormat: '12' });
  assert.deepEqual((voiceSettingChange('Hey Alice', 'off') as any).patch, { heyAlice: false });
  assert.deepEqual((voiceSettingChange('answer length', 'short') as any).patch, { responseLength: 'brief' });
  assert.deepEqual((voiceSettingChange('speaking speed', 'faster') as any).patch, { speechRate: 1.2 });
  assert.ok('error' in voiceSettingChange('serverUrl', 'https://evil.example'));
  assert.ok('error' in voiceSettingChange('emergency contacts', 'none'));
  assert.ok('error' in voiceSettingChange('confirmActions', 'off'));
  assert.ok('error' in voiceSettingChange('speaking speed', '9'));
});

test('the clock setting changes how times are written', () => {
  const d = new Date(2026, 0, 5, 14, 5);
  setClockFormat('24'); assert.equal(clockTime(d), '14:05'); assert.deepEqual(clockParts(d), { time: '14:05', ampm: '' });
  setClockFormat(''); assert.equal(clockTime(d), '2:05 PM'); assert.deepEqual(clockParts(d), { time: '2:05', ampm: 'PM' });
  setClockFormat('24'); assert.equal(clockTime(new Date(2026, 0, 5, 0, 30)), '00:30');
  setClockFormat('');
});

test('the live tool lists every setting Alice can change', async () => {
  const { readFileSync } = await import('node:fs');
  const live = readFileSync(new URL('../src/live.ts', import.meta.url), 'utf8');
  const { VOICE_SETTING_NAMES } = await import('../src/settingsVoiceCore');
  const line = live.split('\n').find((l) => l.includes("name: 'change_setting'")) ?? '';
  for (const n of VOICE_SETTING_NAMES) assert.ok(line.includes(n), n);
});

test('morning briefing time by voice', async () => {
  const { VOICE_SETTINGS } = await import('../src/settingsVoiceCore');
  assert.deepEqual(VOICE_SETTINGS.briefing_time.read('6:30')?.patch, { briefingHour: 6, briefingMinute: 30, morningBriefing: true });
  assert.deepEqual(VOICE_SETTINGS.briefing_time.read('7 pm')?.patch, { briefingHour: 19, briefingMinute: 0, morningBriefing: true });
  assert.equal(VOICE_SETTINGS.briefing_time.read('soon'), null);
});
