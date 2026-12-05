/**
 * Scan to Calendar sheet: take a photo / pick a photo or PDF → review every event Alice found (edit, select,
 * pick your row on a roster, pick the calendar) → save. Nothing is saved until you tap Save.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Btn, C, F, Glass, Ionicons, S, tick } from '../ui';
import { scan, writableCalendars, saveDrafts, openInEditor, shareICS, SaveReport } from '../scanCalendar';
import { EventDraft, ScanResult, canSave, needsReview, isPink } from '../scanCalendarCore';
import { getSettings, updateSettings } from '../settings';

import { onScanRequest } from '../triggers';
export { requestScan } from '../triggers';

type Cal = { id: string; title: string; color?: string; source?: { name?: string } };

export function ScanHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => onScanRequest(() => setOpen(true)), []);
  return open ? <ScanSheet onClose={() => setOpen(false)} /> : null;
}

function ScanSheet({ onClose }: { onClose: () => void }) {
  const inset = useSafeAreaInsets();
  const [busy, setBusy] = useState<string>('');
  const [err, setErr] = useState('');
  const [res, setRes] = useState<ScanResult | null>(null);
  const [drafts, setDrafts] = useState<EventDraft[]>([]);
  const [row, setRow] = useState<string | null>(null);
  const [cals, setCals] = useState<Cal[]>([]);
  const [calId, setCalId] = useState<string>('');
  const [report, setReport] = useState<SaveReport | null>(null);
  const batch = useRef(Date.now().toString(36)).current;
  const [showSource, setShowSource] = useState<string | null>(null);

  const go = async (source: 'camera' | 'library' | 'file') => {
    setErr(''); setBusy('Reading it…');
    try {
      const r = await scan(source);
      if (!r) { setBusy(''); return; }
      setRes(r); setDrafts(r.events.map((e) => ({ ...e })));
      const { calendars, defaultId } = await writableCalendars();
      setCals(calendars as any);
      const remembered = getSettings().scanCalendarId;
      setCalId(calendars.find((c) => c.id === remembered)?.id ?? defaultId ?? calendars[0]?.id ?? '');
    } catch (e: any) { setErr(String(e?.message ?? e)); }
    setBusy('');
  };

  const visible = useMemo(() => drafts.filter((d) => !row || d.row === row), [drafts, row]);
  const chosen = visible.filter((d) => d.selected);
  const edit = (id: string, patch: Partial<EventDraft>) => setDrafts((ds) => ds.map((d) => (d.id === id ? { ...d, ...patch, issues: patch.date || patch.start ? d.issues.filter((x) => !/date|time/i.test(x)) : d.issues } : d)));

  const save = async (includeDuplicates = false) => {
    if (!calId) { setErr('Pick a calendar first.'); return; }
    setErr(''); setBusy(`Saving ${chosen.length} event${chosen.length === 1 ? '' : 's'}…`);
    updateSettings({ scanCalendarId: calId });
    try { const r = await saveDrafts(chosen, calId, batch, includeDuplicates); setReport(r); if (r.saved) tick('success'); }
    catch (e: any) { setErr(`${String(e?.message ?? e)} Tap Save again; events already saved won't be added twice.`); }
    setBusy('');
  };

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', padding: 18, paddingBottom: 6 }}>
          <Text style={{ flex: 1, fontFamily: F.light, fontSize: 26, color: C.ink, letterSpacing: -0.4 }}>Scan to Calendar</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close"><Ionicons name="close" size={26} color={C.ink} /></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: inset.bottom + 120, gap: 14 }} keyboardShouldPersistTaps="handled">
          {!res && !busy ? (
            <View style={{ gap: 12 }}>
              <Text style={S.dim}>A flyer, appointment card, school or sports schedule, work roster, or a screenshot with several meetings. You'll check everything before it's saved.</Text>
              <Btn icon="camera" title="Take a photo" onPress={() => go('camera')} />
              <Btn kind="ghost" icon="images-outline" title="Choose a photo or screenshot" onPress={() => go('library')} />
              <Btn kind="ghost" icon="document-outline" title="Choose a PDF" onPress={() => go('file')} />
            </View>
          ) : null}
          {busy ? <View style={{ alignItems: 'center', gap: 10, paddingVertical: 30 }}><ActivityIndicator color={C.violet} /><Text style={S.dim}>{busy}</Text></View> : null}
          {err ? <Text style={{ color: C.red, fontFamily: F.regular, fontSize: 14 }}>{err}</Text> : null}

          {report ? (
            <Glass style={{ padding: 16, gap: 8 }}>
              <Text style={{ color: C.ink, fontFamily: F.semibold, fontSize: 17 }}>{report.saved ? `Saved ${report.saved} event${report.saved === 1 ? '' : 's'}${report.calendarTitle ? ` to "${report.calendarTitle}"` : ''}.` : 'Nothing new was saved.'}</Text>
              {report.alreadySaved ? <Text style={S.dim}>{report.alreadySaved} were already saved earlier in this scan, so they weren't added again.</Text> : null}
              {report.skippedDuplicates.length ? <>
                <Text style={{ color: C.amber, fontFamily: F.regular, fontSize: 14 }}>Already on your calendar (left out): {report.skippedDuplicates.join(', ')}</Text>
                <Btn kind="ghost" title="Add them anyway" onPress={() => save(true)} />
              </> : null}
              {report.failed.length ? <Text style={{ color: C.red, fontFamily: F.regular, fontSize: 14 }}>Not saved: {report.failed.map((f) => `${f.title} (${f.why})`).join('; ')}</Text> : null}
              <Btn title="Done" onPress={onClose} />
            </Glass>
          ) : null}

          {res && !report && !busy ? <>
            <Text style={S.dim}>{drafts.length ? `Found ${drafts.length} event${drafts.length === 1 ? '' : 's'}. Check them, fix anything flagged, then save.` : 'No events found in that.'}</Text>

            {res.kind === 'roster' && res.rows.length > 1 ? (
              <View style={{ gap: 8 }}>
                <Text style={{ color: C.ink, fontFamily: F.semibold, fontSize: 15 }}>Whose shifts?</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {[null, ...res.rows].map((r) => (
                    <Pressable key={r ?? 'all'} onPress={() => { tick('select'); setRow(r); }} style={[chip, row === r && chipOn]}><Text style={chipText}>{r ?? 'Everyone'}</Text></Pressable>
                  ))}
                </View>
              </View>
            ) : null}

            {visible.map((d) => (
              <Glass key={d.id} style={{ padding: 14, gap: 10, borderColor: needsReview(d) ? 'rgba(255,190,92,0.5)' : undefined }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Pressable onPress={() => edit(d.id, { selected: !d.selected })} accessibilityRole="checkbox" accessibilityState={{ checked: d.selected }} hitSlop={8}>
                    <Ionicons name={d.selected ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={d.selected ? C.violet : C.faint} />
                  </Pressable>
                  <TextInput value={d.title} onChangeText={(t) => edit(d.id, { title: t })} style={{ flex: 1, color: C.ink, fontFamily: F.semibold, fontSize: 16 }} accessibilityLabel="Event title" />
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <Field label="Date" value={d.date ?? ''} onChange={(t) => edit(d.id, { date: t || undefined })} ph="YYYY-MM-DD" />
                  <Field label="Start" value={d.allDay ? 'all day' : d.start ?? ''} onChange={(t) => edit(d.id, { start: /^\d{1,2}:\d{2}$/.test(t) ? t.padStart(5, '0') : t || undefined, allDay: /all/i.test(t) })} ph="HH:MM" />
                  <Field label={d.end ? 'End' : 'Minutes'} value={d.end ?? String(d.durationMin)} onChange={(t) => (/:/.test(t) ? edit(d.id, { end: t }) : edit(d.id, { end: undefined, durationMin: Math.max(5, Number(t) || 60) }))} ph="60" />
                </View>
                <Field label="Place" value={d.location ?? ''} onChange={(t) => edit(d.id, { location: t || undefined })} ph="optional" />
                {d.issues.length ? <Text style={{ color: C.amber, fontFamily: F.regular, fontSize: 13 }}>Check: {d.issues.join(', ')}{d.dateText ? ` (printed as "${d.dateText}")` : ''}</Text> : null}
                {d.timeZone ? <Text style={S.dim}>Time zone printed on it: {d.timeZone}</Text> : null}
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  {d.source ? <Pressable onPress={() => setShowSource(showSource === d.id ? null : d.id)}><Text style={{ color: C.violet, fontFamily: F.medium, fontSize: 13 }}>{showSource === d.id ? 'Hide source' : 'Show source text'}</Text></Pressable> : null}
                  {visible.length === 1 ? <Pressable onPress={() => openInEditor(d, calId).catch((e) => setErr(String(e?.message ?? e)))}><Text style={{ color: C.violet, fontFamily: F.medium, fontSize: 13 }}>Open in Calendar's editor</Text></Pressable> : null}
                </View>
                {showSource === d.id ? <Text style={{ color: C.sub, fontFamily: F.regular, fontSize: 13, fontStyle: 'italic' }}>"{d.source}"</Text> : null}
              </Glass>
            ))}

            {cals.length ? (
              <View style={{ gap: 8 }}>
                <Text style={{ color: C.ink, fontFamily: F.semibold, fontSize: 15 }}>Save to</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {[...cals].sort((a, b) => Number(isPink(b.color)) - Number(isPink(a.color))).map((c) => (
                    <Pressable key={c.id} onPress={() => { tick('select'); setCalId(c.id); }} style={[chip, calId === c.id && chipOn, { flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
                      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.color ?? C.violet }} />
                      <Text style={chipText}>{c.title}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
          </> : null}
        </ScrollView>

        {res && !report && !busy && drafts.length ? (
          <View style={{ position: 'absolute', left: 18, right: 18, bottom: inset.bottom + 16, flexDirection: 'row', gap: 10 }}>
            <Btn style={{ flex: 1 }} kind="ghost" icon="share-outline" title=".ics file" onPress={() => shareICS(chosen.filter(canSave)).catch((e) => setErr(String(e?.message ?? e)))} />
            <Btn style={{ flex: 2 }} icon="calendar" title={`Save ${chosen.length}`} disabled={!chosen.length || chosen.some((d) => !canSave(d))} onPress={() => save()} />
          </View>
        ) : null}
        {res && !report && !busy && chosen.some((d) => !canSave(d)) ? <Text style={{ position: 'absolute', bottom: inset.bottom + 74, left: 18, right: 18, color: C.amber, fontFamily: F.regular, fontSize: 13, textAlign: 'center' }}>Add a date and start time (or "all day") to every selected event, or unselect it.</Text> : null}
      </View>
    </Modal>
  );
}

function Field({ label, value, onChange, ph }: { label: string; value: string; onChange: (t: string) => void; ph?: string }) {
  return (
    <View style={{ flex: 1, gap: 3 }}>
      <Text style={{ color: C.faint, fontFamily: F.medium, fontSize: 11 }}>{label}</Text>
      <TextInput value={value} onChangeText={onChange} placeholder={ph} placeholderTextColor={C.faint}
        style={{ color: C.ink, fontFamily: F.regular, fontSize: 15, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderColor: C.glassBorder }} />
    </View>
  );
}

const chip = { paddingVertical: 7, paddingHorizontal: 12, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' };
const chipOn = { backgroundColor: 'rgba(140,107,255,0.25)', borderColor: 'rgba(140,107,255,0.7)' };
const chipText = { color: C.ink, fontFamily: F.medium, fontSize: 13 };
