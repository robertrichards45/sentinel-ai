/** Pure Direct Apple iCloud / CalDAV Synchronization core (AL-14).
 *  Builds CalDAV XML/ICS payloads and resolves conflicts without Google Calendar as an intermediary. */

export type CalendarEventRecord = {
  uid: string;
  calendarId: string;
  provider: 'icloud' | 'local' | 'other';
  title: string;
  startIso: string;
  endIso: string;
  allDay: boolean;
  location?: string;
  notes?: string;
  recurrenceRule?: string;
  etag?: string;
  updatedAt: number;
};

export function isIcloudCaldavHost(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /(^|\.)icloud\.com$/i.test(u.hostname);
  } catch {
    return false;
  }
}

export function buildCaldavReportBody(startIso: string, endIso: string): string {
  const fmt = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  return [
    '<?xml version="1.0" encoding="utf-8" ?>',
    '<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav">',
    '  <D:prop><D:getetag/><C:calendar-data/></D:prop>',
    '  <C:filter><C:comp-filter name="VCALENDAR"><C:comp-filter name="VEVENT">',
    `    <C:time-range start="${fmt(startIso)}" end="${fmt(endIso)}"/>`,
    '  </C:comp-filter></C:comp-filter></C:filter>',
    '</C:calendar-query>',
  ].join('\n');
}

function escapeIcs(s: string): string {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

export function serializeVEvent(ev: CalendarEventRecord): string {
  const fmtDt = (iso: string, allDay: boolean) =>
    allDay ? iso.slice(0, 10).replace(/-/g, '') : iso.replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Alice Sentinel AI//CalDAV//EN',
    'BEGIN:VEVENT',
    `UID:${ev.uid}`,
    `SUMMARY:${escapeIcs(ev.title)}`,
    ev.allDay ? `DTSTART;VALUE=DATE:${fmtDt(ev.startIso, true)}` : `DTSTART:${fmtDt(ev.startIso, false)}`,
    ev.allDay ? `DTEND;VALUE=DATE:${fmtDt(ev.endIso, true)}` : `DTEND:${fmtDt(ev.endIso, false)}`,
  ];
  if (ev.location) lines.push(`LOCATION:${escapeIcs(ev.location)}`);
  if (ev.notes) lines.push(`DESCRIPTION:${escapeIcs(ev.notes)}`);
  if (ev.recurrenceRule) lines.push(`RRULE:${ev.recurrenceRule}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n');
}

/** Never silently overwrites a more recent change: compares updatedAt timestamps and etags. */
export function resolveCalendarSyncConflict(
  local: CalendarEventRecord,
  remote: CalendarEventRecord,
): { winner: 'local' | 'remote' | 'conflict'; record: CalendarEventRecord } {
  if (local.etag && remote.etag && local.etag === remote.etag) {
    return { winner: 'remote', record: remote };
  }
  if (local.updatedAt > remote.updatedAt + 1000) {
    return { winner: 'local', record: local };
  }
  if (remote.updatedAt > local.updatedAt + 1000) {
    return { winner: 'remote', record: remote };
  }
  return { winner: 'conflict', record: remote };
}
