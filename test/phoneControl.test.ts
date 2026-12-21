import test from 'node:test';
import assert from 'node:assert/strict';
import { phoneCommand, organizePlan, FORBIDDEN } from '../src/phoneControlCore';

test('phone commands normalize plain requests for the Alice Phone shortcut', () => {
  assert.deepEqual(phoneCommand('light mode', ''), { setting: 'appearance', value: 'light', text: 'appearance light', label: 'Light mode' });
  assert.equal((phoneCommand('Wi-Fi', 'off') as any).text, 'wifi off');
  assert.equal((phoneCommand('brightness', '40%') as any).text, 'brightness 40');
  assert.equal((phoneCommand('volume', 'max') as any).text, 'volume 100');
  assert.equal((phoneCommand('focus', 'work') as any).text, 'focus work');
  assert.equal((phoneCommand('do not disturb', 'off') as any).text, 'focus off');
  assert.ok('error' in phoneCommand('brightness', '140'));
  assert.ok('error' in phoneCommand('change my passcode', 'x'));
  assert.ok(FORBIDDEN.some((f) => f.re.test('uninstall the apps I never use')));
});
test('file organizing only moves files into type folders (optionally by year)', () => {
  const plan = organizePlan([{ name: 'Leave Form.pdf' }, { name: 'IMG_0042.HEIC', modified: Date.UTC(2025, 5, 1) }, { name: 'roster.xlsx' }, { name: '.hidden' }, { name: 'notes' }], { byYear: true });
  assert.deepEqual(plan, [{ name: 'Leave Form.pdf', folder: 'PDFs' }, { name: 'IMG_0042.HEIC', folder: 'Photos/2025' }, { name: 'roster.xlsx', folder: 'Spreadsheets' }, { name: 'notes', folder: 'Other' }]);
});
