import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isIcloudCaldavHost,
  buildCaldavReportBody,
  serializeVEvent,
  resolveCalendarSyncConflict,
  type CalendarEventRecord,
} from '../src/caldavCore';

test('caldavCore validates iCloud hosts, builds CalDAV/ICS, and resolves conflicts safely', () => {
  assert.equal(isIcloudCaldavHost('https://caldav.icloud.com/123/calendars/'), true);
  assert.equal(isIcloudCaldavHost('https://evil.example.com/icloud.com'), false);

  const report = buildCaldavReportBody('2026-12-20T00:00:00.000Z', '2026-12-27T00:00:00.000Z');
  assert.ok(report.includes('<C:time-range start="20261220T000000Z" end="20261227T000000Z"/>'));

  const ev: CalendarEventRecord = {
    uid: 'ev-1', calendarId: 'work', provider: 'icloud', title: 'Shift Briefing',
    startIso: '2026-12-21T14:00:00.000Z', endIso: '2026-12-21T15:00:00.000Z',
    allDay: false, location: 'MCLB Albany', updatedAt: 5000,
  };
  const ics = serializeVEvent(ev);
  assert.ok(ics.includes('UID:ev-1'));
  assert.ok(ics.includes('SUMMARY:Shift Briefing'));
  assert.ok(ics.includes('LOCATION:MCLB Albany'));

  const newerLocal = { ...ev, title: 'Updated Briefing', updatedAt: 9000 };
  assert.equal(resolveCalendarSyncConflict(newerLocal, ev).winner, 'local');

  const tie = { ...ev, etag: 'e1' };
  const tieRemote = { ...ev, etag: 'e2' };
  assert.equal(resolveCalendarSyncConflict(tie, tieRemote).winner, 'conflict');
});
