const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createDesktopCalendar } = require('../src/calendar');

test('desktop calendar caches offline edits, rejects non-iCloud URLs, and syncs pending events via CalDAV', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'alice-cal-'));
  const filePath = path.join(dir, 'cal.json');
  const credPath = path.join(dir, 'icloud.cred');

  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body });
    return { ok: true, status: 201, headers: { get: (k) => (k === 'etag' ? '"etag-1"' : null) } };
  };

  const cal = createDesktopCalendar({ filePath, credPath, fetchImpl: mockFetch });
  assert.throws(() => cal.saveIcloudCredentials({ caldavUrl: 'https://google.com/cal', appleIdEmail: 'a@b.com', appSpecificPassword: 'pw' }));

  const ev = cal.upsertEvent({ title: 'Watch Briefing', calendarId: 'work', startIso: '2026-12-21T14:00:00Z' }, 1000);
  assert.equal(cal.snapshot().pendingCount, 1);

  cal.saveIcloudCredentials({ caldavUrl: 'https://caldav.icloud.com/123/calendars/work', appleIdEmail: 'a@icloud.com', appSpecificPassword: 'app-pw-123' });
  const res = await cal.syncNow(2000);
  assert.equal(res.ok, true);
  assert.equal(res.pushed, 1);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].method, 'PUT');
  assert.equal(calls[1].method, 'REPORT');
  assert.ok(calls[0].body.includes('SUMMARY:Watch Briefing'));
  assert.equal(cal.snapshot().pendingCount, 0);

  // Reload from disk preserves synced state
  const cal2 = createDesktopCalendar({ filePath, credPath, fetchImpl: mockFetch });
  assert.equal(cal2.snapshot().events[0].uid, ev.uid);
  assert.equal(cal2.snapshot().sync.connected, true);

  cal2.disconnectIcloud();
  assert.equal(cal2.snapshot().sync.connected, false);
  fs.rmSync(dir, { recursive: true, force: true });
});
