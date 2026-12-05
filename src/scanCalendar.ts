/**
 * Scan to Calendar: a photo, screenshot or PDF → every event in it → your review → saved.
 * Saving is tracked per batch, so if it stops halfway (call, crash, no signal), Save again picks up where it
 * left off instead of adding everything twice; possible duplicates already on the calendar are flagged.
 */
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Calendar from 'expo-calendar';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { respond } from './ai';
import { Platform } from 'react-native';
import { ensureRead, writableCalendar } from './calendarKit';
import { allDaySpan } from './calendarCore';
import { readJson, writeJson } from './storage';
import { note } from './diary';
import { EventDraft, ScanResult, SCAN_PROMPT, parseScan, timesFor, sameEvent, toICS, canSave } from './scanCalendarCore';

const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return 'local'; } };

/** Pick the picture or file, read it, and return the drafts (nothing is saved yet). */
export async function scan(source: 'camera' | 'library' | 'file'): Promise<ScanResult | null> {
  let image: string | undefined, file: { mime: string; base64: string; name: string } | undefined;
  if (source === 'file') {
    const r = await DocumentPicker.getDocumentAsync({ type: ['application/pdf', 'image/*'], copyToCacheDirectory: true });
    if (r.canceled || !r.assets?.[0]) return null;
    const a = r.assets[0];
    const b64 = await new File(a.uri).base64();
    if ((a.mimeType ?? '').startsWith('image/')) image = b64; else file = { mime: a.mimeType ?? 'application/pdf', base64: b64, name: a.name ?? 'schedule.pdf' };
  } else {
    if (source === 'camera') { const p = await ImagePicker.requestCameraPermissionsAsync(); if (!p.granted) throw new Error('Alice needs camera access for that. Allow it in Settings, Alice, Camera.'); }
    const opts: ImagePicker.ImagePickerOptions = { base64: true, quality: 0.7, mediaTypes: ['images'] };
    const r = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (r.canceled || !r.assets?.[0]?.base64) return null;
    image = r.assets[0].base64;
  }
  const reply = await respond('general', SCAN_PROMPT(new Date(), tz()), [], 'List every event in this.', image, file);
  const res = parseScan(reply.text);
  note('scan-calendar', { source, events: res?.events.length ?? -1, kind: res?.kind });
  if (!res) throw new Error("I couldn't read any events from that. Try a sharper photo, closer and flat.");
  return res;
}

export async function writableCalendars() {
  await ensureRead(); // full access: the duplicate check reads what's already there
  const all: any[] = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
  let defId: string | undefined; try { defId = (Calendar.getDefaultCalendarSync() as any)?.id; } catch {}
  return { calendars: all.filter((c) => c.allowsModifications), defaultId: defId };
}

type Batch = { id: string; calendarId: string; saved: Record<string, string> }; // draft key → event id
const keyOf = (e: EventDraft) => { const t = timesFor(e); return `${e.title.toLowerCase()}|${t?.start.toISOString() ?? e.date}`; };

export type SaveReport = { saved: number; skippedDuplicates: string[]; alreadySaved: number; failed: { title: string; why: string }[]; calendarTitle?: string };

/**
 * Save the chosen drafts. batchId ties retries together: drafts saved in an earlier try are skipped.
 * Events that look identical to one already on that calendar are left out (listed in the report) unless
 * includeDuplicates is set.
 */
export async function saveDrafts(drafts: EventDraft[], calendarId: string, batchId: string, includeDuplicates = false): Promise<SaveReport> {
  const batches = await readJson<Batch[]>('scanBatches.json', []);
  let b = batches.find((x) => x.id === batchId);
  if (!b) { b = { id: batchId, calendarId, saved: {} }; batches.push(b); }
  const rep: SaveReport = { saved: 0, skippedDuplicates: [], alreadySaved: 0, failed: [] };
  const cal: any = (await Calendar.getCalendars(Calendar.EntityTypes.EVENT)).find((c: any) => c.id === calendarId);
  if (!cal) throw new Error("That calendar isn't available anymore. Pick another.");
  rep.calendarTitle = cal.title;
  for (const e of drafts) {
    if (!canSave(e)) { rep.failed.push({ title: e.title, why: 'needs a date and time' }); continue; }
    const k = keyOf(e);
    if (b.saved[k]) { rep.alreadySaved++; continue; }
    const t = timesFor(e)!;
    try {
      if (!includeDuplicates) {
        const near: any[] = await Calendar.listEvents([calendarId], new Date(t.start.getTime() - 3600_000), new Date(t.start.getTime() + 3600_000)).catch(() => []);
        if (near.some((x) => sameEvent({ title: x.title, start: new Date(x.startDate as any) }, { title: e.title, start: t.start }))) { rep.skippedDuplicates.push(e.title); continue; }
      }
      const span = e.allDay || !e.start ? allDaySpan(e.date!, e.date, Platform.OS === 'android' ? 'android' : 'ios')! : null;
      const ev: any = await cal.createEvent({
        title: e.title, startDate: span?.start ?? t.start, endDate: span?.end ?? t.end, allDay: !!span,
        location: e.location, notes: [e.notes, e.source ? `From: ${e.source}` : ''].filter(Boolean).join('\n\n') || undefined,
        timeZone: span?.timeZone ?? (e.timeZone || tz()),
        ...(e.recurrence ? { recurrenceRule: { frequency: e.recurrence as any } } : {}),
        ...(e.reminderMin !== undefined ? { alarms: [{ relativeOffset: -e.reminderMin }] } : {}),
      });
      b.saved[k] = ev.id; rep.saved++;
      await writeJson('scanBatches.json', batches.slice(-30)); // after every event, so a crash mid-batch can resume
    } catch (err: any) { rep.failed.push({ title: e.title, why: String(err?.message ?? err).slice(0, 120) }); }
  }
  await writeJson('scanBatches.json', batches.slice(-30));
  note('scan-save', { saved: rep.saved, dup: rep.skippedDuplicates.length, failed: rep.failed.length });
  return rep;
}

/** Apple's own event editor for one event (you finish and save it there). */
export async function openInEditor(e: EventDraft, calendarId?: string) {
  const t = timesFor(e);
  const cal: any = await writableCalendar(calendarId);
  await cal.addEventWithForm({ title: e.title, ...(t ? { startDate: t.start, endDate: t.end, allDay: t.allDay } : {}), location: e.location, notes: e.notes });
}

/** The .ics backup: share it to Calendar, Mail, Files… */
export async function shareICS(drafts: EventDraft[]) {
  const f = new File(Paths.cache, `Alice events ${new Date().toISOString().slice(0, 10)}.ics`);
  if (f.exists) f.delete();
  f.create(); f.write(toICS(drafts));
  await Sharing.shareAsync(f.uri, { mimeType: 'text/calendar', UTI: 'com.apple.ical.ics', dialogTitle: 'Calendar file' });
}
