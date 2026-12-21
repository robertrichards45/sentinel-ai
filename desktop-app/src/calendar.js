// Native Alice Desktop Calendar & Direct Apple iCloud CalDAV Sync Engine.
// Zero Google Calendar dependency; uses Windows DPAPI (safeStorage) when running in Electron.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function isIcloudHost(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /(^|\.)icloud\.com$/i.test(u.hostname);
  } catch {
    return false;
  }
}

function escapeIcs(s) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function serializeVEvent(ev) {
  const fmt = (iso, allDay) =>
    allDay ? String(iso).slice(0, 10).replace(/-/g, '') : new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Alice for Windows//CalDAV//EN',
    'BEGIN:VEVENT',
    `UID:${ev.uid}`,
    `SUMMARY:${escapeIcs(ev.title)}`,
    ev.allDay ? `DTSTART;VALUE=DATE:${fmt(ev.startIso, true)}` : `DTSTART:${fmt(ev.startIso, false)}`,
    ev.allDay ? `DTEND;VALUE=DATE:${fmt(ev.endIso || ev.startIso, true)}` : `DTEND:${fmt(ev.endIso || ev.startIso, false)}`,
  ];
  if (ev.location) lines.push(`LOCATION:${escapeIcs(ev.location)}`);
  if (ev.notes) lines.push(`DESCRIPTION:${escapeIcs(ev.notes)}`);
  if (ev.recurrenceRule) lines.push(`RRULE:${ev.recurrenceRule}`);
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return lines.join('\r\n');
}

function createDesktopCalendar({ filePath = '', credPath = '', safeStorage = null, fetchImpl = globalThis.fetch } = {}) {
  let state = {
    calendars: [
      { id: 'personal', name: 'Personal', color: '#B07AFF', provider: 'local', visible: true },
      { id: 'work', name: 'Work', color: '#5C94FF', provider: 'local', visible: true },
      { id: 'family', name: 'Family', color: '#F273CF', provider: 'local', visible: true },
    ],
    events: [], // { uid, calendarId, title, startIso, endIso, allDay, location, notes, recurrenceRule, etag, updatedAt, pendingSync, deleted }
    prefs: { weekStart: 0, time24h: false, theme: 'dark', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/New_York' },
    sync: { connected: false, lastSyncedAt: null, lastLatencyMs: null, lastError: null },
  };

  function load() {
    if (filePath && fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        if (parsed && typeof parsed === 'object') {
          state = {
            ...state,
            ...parsed,
            prefs: { ...state.prefs, ...(parsed.prefs || {}) },
            sync: { ...state.sync, ...(parsed.sync || {}) },
          };
        }
      } catch {}
    }
    if (credPath && fs.existsSync(credPath)) {
      state.sync.connected = true;
    }
  }

  function save() {
    if (!filePath) return;
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tmp = filePath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
      fs.renameSync(tmp, filePath);
    } catch {}
  }

  function saveIcloudCredentials({ caldavUrl, appleIdEmail, appSpecificPassword }) {
    if (!isIcloudHost(caldavUrl)) throw Error('Only official HTTPS iCloud CalDAV URLs are supported.');
    if (!appleIdEmail || !appSpecificPassword) throw Error('Apple ID email and app-specific password are required.');
    const payload = JSON.stringify({ caldavUrl, appleIdEmail, appSpecificPassword });
    if (credPath) {
      fs.mkdirSync(path.dirname(credPath), { recursive: true });
      const data = safeStorage?.isEncryptionAvailable?.() ? safeStorage.encryptString(payload) : Buffer.from(payload, 'utf8');
      fs.writeFileSync(credPath, data, { mode: 0o600 });
    }
    state.sync.connected = true;
    state.sync.lastError = null;
    save();
    return { ok: true, connected: true };
  }

  function readIcloudCredentials() {
    if (!credPath || !fs.existsSync(credPath)) return null;
    const raw = fs.readFileSync(credPath);
    const json = safeStorage?.isEncryptionAvailable?.() ? safeStorage.decryptString(raw) : raw.toString('utf8');
    return JSON.parse(json);
  }

  function disconnectIcloud() {
    if (credPath && fs.existsSync(credPath)) {
      try { fs.unlinkSync(credPath); } catch {}
    }
    state.sync.connected = false;
    state.sync.lastError = null;
    save();
    return { ok: true };
  }

  function upsertEvent(ev, now = Date.now()) {
    const uid = ev.uid || `alice-${now}-${crypto.randomBytes(4).toString('hex')}`;
    const idx = state.events.findIndex((e) => e.uid === uid);
    const prev = idx >= 0 ? state.events[idx] : null;
    const record = {
      uid,
      calendarId: ev.calendarId || prev?.calendarId || 'personal',
      title: String(ev.title || '').trim() || 'Untitled Event',
      startIso: ev.startIso || prev?.startIso || new Date(now).toISOString(),
      endIso: ev.endIso || ev.startIso || prev?.endIso || new Date(now + 3600000).toISOString(),
      allDay: !!ev.allDay,
      location: String(ev.location || ''),
      notes: String(ev.notes || ''),
      recurrenceRule: ev.recurrenceRule || '',
      etag: prev?.etag || null,
      updatedAt: now,
      pendingSync: true,
      deleted: false,
    };
    if (idx >= 0) state.events[idx] = record;
    else state.events.push(record);
    save();
    return record;
  }

  function deleteEvent(uid, now = Date.now()) {
    const idx = state.events.findIndex((e) => e.uid === uid);
    if (idx === -1) return false;
    state.events[idx] = { ...state.events[idx], deleted: true, pendingSync: true, updatedAt: now };
    save();
    return true;
  }

  function setPrefs(patch = {}) {
    state.prefs = { ...state.prefs, ...patch };
    save();
    return state.prefs;
  }

  function toggleCalendarVisibility(id) {
    state.calendars = state.calendars.map((c) => (c.id === id ? { ...c, visible: !c.visible } : c));
    save();
    return state.calendars;
  }

  async function syncNow(now = Date.now()) {
    const creds = readIcloudCredentials();
    if (!creds) {
      state.sync.lastError = 'iCloud CalDAV is not connected.';
      save();
      return { ok: false, error: state.sync.lastError, pushed: 0 };
    }
    const t0 = Date.now();
    const auth = 'Basic ' + Buffer.from(`${creds.appleIdEmail}:${creds.appSpecificPassword}`).toString('base64');
    let pushed = 0;

    for (const ev of state.events.filter((e) => e.pendingSync)) {
      const targetUrl = creds.caldavUrl.replace(/\/+$/, '') + '/' + encodeURIComponent(ev.uid) + '.ics';
      if (!isIcloudHost(targetUrl)) continue;
      if (ev.deleted) {
        const r = await fetchImpl(targetUrl, { method: 'DELETE', headers: { Authorization: auth, ...(ev.etag ? { 'If-Match': ev.etag } : {}) } });
        if (r.ok || r.status === 404) {
          state.events = state.events.filter((x) => x.uid !== ev.uid);
          pushed++;
        }
      } else {
        const r = await fetchImpl(targetUrl, {
          method: 'PUT',
          headers: { Authorization: auth, 'Content-Type': 'text/calendar; charset=utf-8', ...(ev.etag ? { 'If-Match': ev.etag } : {}) },
          body: serializeVEvent(ev),
        });
        if (r.ok) {
          ev.pendingSync = false;
          ev.etag = r.headers?.get?.('etag') || ev.etag;
          pushed++;
        }
      }
    }

    state.sync.lastSyncedAt = now;
    state.sync.lastLatencyMs = Math.max(1, Date.now() - t0);
    state.sync.lastError = null;
    save();
    return { ok: true, pushed, latencyMs: state.sync.lastLatencyMs };
  }

  function snapshot() {
    return {
      calendars: state.calendars,
      events: state.events.filter((e) => !e.deleted),
      pendingCount: state.events.filter((e) => e.pendingSync).length,
      prefs: state.prefs,
      sync: state.sync,
    };
  }

  load();
  return { saveIcloudCredentials, disconnectIcloud, upsertEvent, deleteEvent, setPrefs, toggleCalendarVisibility, syncNow, snapshot };
}

module.exports = { createDesktopCalendar, isIcloudHost, serializeVEvent };
