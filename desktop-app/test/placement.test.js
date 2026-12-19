const test = require('node:test');
const assert = require('node:assert/strict');
const { corner, settle, restore, remember, isFullScreen } = require('../src/placement');
const primary = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
const second = { id: 2, bounds: { x: 1920, y: 0, width: 2560, height: 1440 }, workArea: { x: 1920, y: 0, width: 2560, height: 1400 } };

test('starts in the bottom-right corner above the taskbar', () => {
  assert.deepEqual(corner(primary.workArea, 88), { x: 1920 - 88 - 12, y: 1040 - 88 - 12 });
});
test('stays on screen and snaps to nearby edges', () => {
  assert.deepEqual(settle({ x: -50, y: 500 }, primary.workArea, 88), { x: 12, y: 500 });
  assert.deepEqual(settle({ x: 1830, y: 940 }, primary.workArea, 88), { x: 1820, y: 940 });
  assert.deepEqual(settle({ x: 900, y: 500 }, primary.workArea, 88), { x: 900, y: 500 });
});
test('remembers its spot per monitor and falls back when that monitor is unplugged', () => {
  const saved = remember({ x: 3000, y: 700 }, [primary, second], 88);
  assert.equal(saved.displayId, 2);
  const back = restore(saved, [primary, second], primary, 88);
  assert.ok(Math.abs(back.x - 3000) <= 1 && Math.abs(back.y - 700) <= 1);
  assert.deepEqual(restore(saved, [primary], primary, 88), corner(primary.workArea, 88));
});
test('notices full-screen games and slideshows, not the desktop', () => {
  assert.equal(isFullScreen({ x: 0, y: 0, width: 1920, height: 1080, process: 'game' }, [primary, second]), true);
  assert.equal(isFullScreen({ x: 0, y: 0, width: 1920, height: 1080, process: 'explorer' }, [primary]), false);
  assert.equal(isFullScreen({ x: 10, y: 10, width: 1200, height: 800, process: 'chrome' }, [primary]), false);
});
