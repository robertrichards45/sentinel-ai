/**
 * Notes (on the Memory tab): every Take Notes session. Search, open, rename, edit the summary, play the audio
 * from any line, turn action items into reminders or calendar events (after you approve a draft), export,
 * and delete the audio, transcript or notes separately.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Calendar from 'expo-calendar';
import * as Clipboard from 'expo-clipboard';
import { createAudioPlayer, AudioPlayer } from 'expo-audio';
import { Btn, C, F, Glass, Ionicons, S, tick } from '../ui';
import {
  listNotes, onNotes, startNotes, stopNotes, resumeNotes, processNotes, updateNote, deleteNotePart, getNote, notesRunning,
} from '../notes';
import { NotesSession, ActionItem, STATUS_LABEL, fmtTime, recordedSec, searchNotes, toMarkdown, locate } from '../notesCore';
import { enablePlaybackSession } from '../voice';

const statusColor = (s: NotesSession) => s.status === 'ready' ? C.mint : s.status === 'failed' ? C.red : s.status === 'interrupted' || s.status === 'paused' ? C.amber : C.cyan;

function Chip({ s }: { s: NotesSession }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.06)' }}>
      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: statusColor(s) }} />
      <Text style={{ fontFamily: F.medium, fontSize: 11, color: C.sub }}>{STATUS_LABEL[s.status]}</Text>
    </View>
  );
}

/** The list on the Memory tab. */
export function NotesPanel() {
  const [all, setAll] = useState<NotesSession[]>([]);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<{ id: string; t?: number } | null>(null);
  useEffect(() => { const load = () => listNotes().then((l) => setAll([...l])); load(); return onNotes(load); }, []);
  const results = useMemo(() => searchNotes([...all].sort((a, b) => b.started - a.started), q), [all, q]);
  const running = notesRunning();
  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Text style={{ fontFamily: F.semibold, fontSize: 20, color: C.ink }}>Notes</Text>
        <Text style={S.dim}>{all.length} saved</Text>
      </View>
      {!running ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Btn style={{ flex: 1 }} icon="mic" title="Take notes" onPress={() => startNotes('meeting')} />
          <Btn style={{ flex: 1 }} kind="ghost" icon="create-outline" title="Quick note" onPress={() => startNotes('quick')} />
        </View>
      ) : null}
      <Glass radius={999} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 8 }}>
        <Ionicons name="search" size={16} color={C.faint} />
        <TextInput value={q} onChangeText={setQ} placeholder="Search notes and transcripts" placeholderTextColor={C.faint}
          style={{ flex: 1, color: C.ink, fontFamily: F.regular, fontSize: 15, paddingVertical: 11 }} accessibilityLabel="Search notes" />
        {q ? <Pressable onPress={() => setQ('')} accessibilityLabel="Clear search"><Ionicons name="close-circle" size={18} color={C.faint} /></Pressable> : null}
      </Glass>
      {results.length ? results.slice(0, 60).map(({ s, t, snippet }) => (
        <Pressable key={s.id} onPress={() => { tick('select'); setOpen({ id: s.id, t }); }} accessibilityRole="button" accessibilityLabel={`${s.title}, ${STATUS_LABEL[s.status]}`}>
          <Glass style={{ padding: 14, gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name={s.mode === 'quick' ? 'create-outline' : 'people-outline'} size={16} color={C.sub} />
              <Text numberOfLines={1} style={{ flex: 1, fontFamily: F.semibold, fontSize: 15, color: C.ink }}>{s.title}</Text>
              <Chip s={s} />
            </View>
            <Text style={{ fontFamily: F.regular, fontSize: 12, color: C.faint }}>{new Date(s.started).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} · {fmtTime(recordedSec(s))}</Text>
            {q && snippet ? <Text numberOfLines={2} style={{ fontFamily: F.regular, fontSize: 13, color: C.sub }}>{t !== undefined ? `[${fmtTime(t)}] ` : ''}{snippet}</Text>
              : s.notes?.summary || s.notes?.cleaned ? <Text numberOfLines={2} style={{ fontFamily: F.regular, fontSize: 13, color: C.sub }}>{s.notes.summary || s.notes.cleaned}</Text> : null}
          </Glass>
        </Pressable>
      )) : <Text style={S.dim}>{q ? 'Nothing matches.' : 'Say "Alice, take notes", tap Take notes, or use the Action button. Lock your phone if you like; Alice keeps recording.'}</Text>}
      {open ? <NoteDetail id={open.id} jumpTo={open.t} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}

/** Plays a session's pieces in order, from any second. */
function usePlayer(s?: NotesSession) {
  const p = useRef<AudioPlayer | null>(null);
  const idx = useRef(0);
  const [playing, setPlaying] = useState(false);
  const stopAll = () => { try { p.current?.remove(); } catch {} p.current = null; setPlaying(false); };
  useEffect(() => stopAll, []);
  const playFrom = async (t: number) => {
    if (!s || s.audioDeleted || !s.segments.length) return;
    stopAll();
    await enablePlaybackSession();
    const { index, within } = locate(s.segments, t);
    const go = (i: number, at: number) => {
      const g = s.segments[i]; if (!g?.file) { setPlaying(false); return; }
      idx.current = i;
      const pl = createAudioPlayer({ uri: g.file });
      p.current = pl;
      pl.addListener('playbackStatusUpdate', (st: any) => { if (st.didJustFinish && p.current === pl) { pl.remove(); if (i + 1 < s.segments.length) go(i + 1, 0); else { p.current = null; setPlaying(false); } } });
      if (at > 0) pl.seekTo(at);
      pl.play(); setPlaying(true);
    };
    go(index, within);
  };
  return { playing, playFrom, stop: stopAll };
}

function Section({ title, items, color }: { title: string; items?: string[]; color?: string }) {
  if (!items?.length) return null;
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontFamily: F.semibold, fontSize: 15, color: color ?? C.ink }}>{title}</Text>
      {items.map((x, i) => <Text key={i} style={{ fontFamily: F.regular, fontSize: 15, lineHeight: 21, color: C.sub }}>•  {x}</Text>)}
    </View>
  );
}

function NoteDetail({ id, jumpTo, onClose }: { id: string; jumpTo?: number; onClose: () => void }) {
  const inset = useSafeAreaInsets();
  const [, setN] = useState(0);
  useEffect(() => onNotes(() => setN((n) => n + 1)), []);
  const s = getNote(id);
  const player = usePlayer(s);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(s?.title ?? '');
  const [summary, setSummary] = useState(s?.notes?.summary ?? s?.notes?.cleaned ?? '');
  const [draft, setDraft] = useState<{ item: ActionItem; kind: 'reminder' | 'calendar' } | null>(null);
  const [tq, setTq] = useState('');
  useEffect(() => { if (s) { setTitle(s.title); setSummary(s.notes?.summary ?? s.notes?.cleaned ?? ''); } }, [s?.notes, s?.title]);
  useEffect(() => { if (jumpTo !== undefined) player.playFrom(jumpTo); }, []);
  if (!s) return null;
  const n = s.notes;
  const busy = s.status === 'transcribing' || s.status === 'summarizing';
  const lines = (s.lines ?? []).filter((l) => !tq || l.text.toLowerCase().includes(tq.toLowerCase()));
  const saveEdits = async () => {
    const patch: Partial<NotesSession> = { title: title.trim() || s.title, titleEdited: true };
    if (n) patch.notes = { ...n, ...(n.cleaned !== undefined && n.summary === undefined ? { cleaned: summary } : { summary }) }, patch.summaryEdited = true;
    await updateNote(s.id, patch); setEditing(false);
  };
  const markdown = () => toMarkdown(getNote(id)!);
  const askDelete = (part: 'audio' | 'transcript' | 'notes' | 'all', label: string) => Alert.alert(`Delete ${label}?`, "This can't be undone.", [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: async () => { player.stop(); await deleteNotePart(s.id, part); if (part === 'all') onClose(); } },
  ]);

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 8, gap: 10 }}>
          <Pressable onPress={() => { player.stop(); onClose(); }} accessibilityRole="button" accessibilityLabel="Close"><Ionicons name="chevron-down" size={26} color={C.ink} /></Pressable>
          <View style={{ flex: 1 }} />
          <Pressable onPress={() => (editing ? saveEdits() : setEditing(true))} accessibilityRole="button"><Text style={{ color: C.violet, fontFamily: F.semibold, fontSize: 16 }}>{editing ? 'Done' : 'Edit'}</Text></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: inset.bottom + 40, gap: 18 }} keyboardShouldPersistTaps="handled">
          {editing
            ? <TextInput value={title} onChangeText={setTitle} style={{ fontFamily: F.light, fontSize: 28, color: C.ink, borderBottomWidth: 1, borderBottomColor: C.glassBorder }} accessibilityLabel="Title" />
            : <Text style={{ fontFamily: F.light, fontSize: 28, lineHeight: 34, color: C.ink, letterSpacing: -0.5 }}>{s.title}</Text>}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Chip s={s} />
            <Text style={S.dim}>{new Date(s.started).toLocaleString()} · {fmtTime(recordedSec(s))} · {s.mode === 'quick' ? 'Quick note' : 'Meeting'}{s.localOnly ? ' · Local only' : ''}</Text>
          </View>
          {s.error ? <Text style={{ color: C.amber, fontFamily: F.regular, fontSize: 14 }}>{s.error}</Text> : null}
          {s.events.length ? (
            <View style={{ gap: 4 }}>{s.events.slice(-4).map((e, i) => <Text key={i} style={{ color: C.amber, fontFamily: F.regular, fontSize: 13 }}>{new Date(e.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}: {e.what}</Text>)}</View>
          ) : null}

          {/* Actions for this session's state */}
          {s.status === 'interrupted' ? <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn style={{ flex: 1 }} icon="play" title="Keep recording" onPress={() => resumeNotes(s.id)} />
            <Btn style={{ flex: 1 }} kind="ghost" icon="checkmark" title="Finish" onPress={() => stopNotes(s.id)} />
          </View> : null}
          {(s.status === 'saved' || s.status === 'failed') && !busy ? <Btn icon="sparkles-outline" title="Make notes" onPress={() => processNotes(s.id)} /> : null}

          {/* Audio */}
          {!s.audioDeleted && s.segments.length ? (
            <Glass style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}>
              <Pressable onPress={() => (player.playing ? player.stop() : player.playFrom(0))} accessibilityRole="button" accessibilityLabel={player.playing ? 'Stop playback' : 'Play recording'}
                style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.violet, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name={player.playing ? 'stop' : 'play'} size={20} color="#fff" />
              </Pressable>
              <Text style={{ flex: 1, color: C.sub, fontFamily: F.regular, fontSize: 14 }}>Recording · {fmtTime(recordedSec(s))} · saved on this iPhone. Tap a line below to play from there.</Text>
            </Glass>
          ) : null}

          {/* Notes */}
          {busy ? <Text style={S.dim}>{STATUS_LABEL[s.status]}…</Text> : null}
          {n ? (
            <View style={{ gap: 16 }}>
              {editing
                ? <TextInput value={summary} onChangeText={setSummary} multiline style={{ color: C.ink, fontFamily: F.regular, fontSize: 16, lineHeight: 23, minHeight: 120, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: C.glassBorder }} accessibilityLabel="Summary" />
                : (n.summary || n.cleaned) ? <Text style={{ color: C.ink, fontFamily: F.regular, fontSize: 16, lineHeight: 23 }}>{n.summary || n.cleaned}</Text> : null}
              <Section title="Key points" items={n.keyPoints} />
              <Section title="Decisions" items={n.decisions} color={C.mint} />
              <Section title="Suggestions (not decided)" items={n.suggestions} />
              {n.actionItems?.length ? (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontFamily: F.semibold, fontSize: 15, color: C.ink }}>Action items</Text>
                  {n.actionItems.map((a, i) => (
                    <Glass key={i} style={{ padding: 12, gap: 8 }}>
                      <Text style={{ color: C.ink, fontFamily: F.medium, fontSize: 15 }}>{a.task}</Text>
                      <Text style={{ color: C.sub, fontFamily: F.regular, fontSize: 13 }}>
                        Owner: {a.owner ?? 'not stated'} · Due: {a.dueText ? `"${a.dueText}"${a.dueISO ? ` (${new Date(a.dueISO + 'T12:00').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })})` : ''}` : 'not stated'}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                        {a.t !== undefined && !s.audioDeleted ? <Pressable onPress={() => player.playFrom(Math.max(0, a.t! - 2))} style={pill}><Ionicons name="play" size={13} color={C.ink} /><Text style={pillText}>{fmtTime(a.t)}</Text></Pressable> : null}
                        {a.done ? <Text style={{ color: C.mint, fontFamily: F.medium, fontSize: 13 }}>{a.done === 'reminder' ? 'Reminder created' : 'Added to calendar'}</Text> : <>
                          <Pressable onPress={() => setDraft({ item: a, kind: 'reminder' })} style={pill}><Ionicons name="alarm-outline" size={13} color={C.ink} /><Text style={pillText}>Create reminder</Text></Pressable>
                          <Pressable onPress={() => setDraft({ item: a, kind: 'calendar' })} style={pill}><Ionicons name="calendar-outline" size={13} color={C.ink} /><Text style={pillText}>Add to calendar</Text></Pressable>
                        </>}
                      </View>
                    </Glass>
                  ))}
                </View>
              ) : null}
              <Section title="Open questions" items={n.openQuestions} color={C.amber} />
              <Section title="Unclear in the recording" items={n.unclear} />
              {s.mode === 'meeting' ? <Btn kind="ghost" icon="swap-horizontal" title="Make it a quick note instead" onPress={() => processNotes(s.id, { modeOverride: 'quick' })} />
                : <Btn kind="ghost" icon="swap-horizontal" title="Make it meeting notes instead" onPress={() => processNotes(s.id, { modeOverride: 'meeting' })} />}
            </View>
          ) : null}

          {/* Transcript */}
          {s.lines?.length ? (
            <View style={{ gap: 10 }}>
              <Text style={{ fontFamily: F.semibold, fontSize: 15, color: C.ink }}>Transcript</Text>
              <TextInput value={tq} onChangeText={setTq} placeholder="Find in transcript" placeholderTextColor={C.faint}
                style={{ color: C.ink, fontFamily: F.regular, fontSize: 15, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: C.glassBorder }} />
              {lines.map((l, i) => (
                <Pressable key={i} onPress={() => !s.audioDeleted && player.playFrom(l.t)} style={{ flexDirection: 'row', gap: 10 }} accessibilityRole="button" accessibilityLabel={`Play from ${fmtTime(l.t)}`}>
                  <Text style={{ width: 48, color: C.violet, fontFamily: F.medium, fontSize: 13, fontVariant: ['tabular-nums'] }}>{fmtTime(l.t)}</Text>
                  <Text style={{ flex: 1, color: C.sub, fontFamily: F.regular, fontSize: 15, lineHeight: 21 }}>{l.text}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {/* Share / delete */}
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Btn style={{ flex: 1 }} kind="ghost" icon="copy-outline" title="Copy" onPress={async () => { await Clipboard.setStringAsync(markdown()); tick('success'); }} />
              <Btn style={{ flex: 1 }} kind="ghost" icon="share-outline" title="Export" onPress={() => Share.share({ message: markdown(), title: s.title })} />
            </View>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {!s.audioDeleted && s.segments.length ? <Pressable onPress={() => askDelete('audio', 'the audio')} style={pill}><Text style={[pillText, { color: C.red }]}>Delete audio</Text></Pressable> : null}
              {s.lines?.length ? <Pressable onPress={() => askDelete('transcript', 'the transcript')} style={pill}><Text style={[pillText, { color: C.red }]}>Delete transcript</Text></Pressable> : null}
              {n ? <Pressable onPress={() => askDelete('notes', 'the notes')} style={pill}><Text style={[pillText, { color: C.red }]}>Delete notes</Text></Pressable> : null}
              <Pressable onPress={() => askDelete('all', 'everything in this session')} style={pill}><Text style={[pillText, { color: C.red }]}>Delete all</Text></Pressable>
            </View>
          </View>
        </ScrollView>
        {draft ? <ItemDraft s={s} item={draft.item} kind={draft.kind} onClose={() => setDraft(null)} /> : null}
      </View>
    </Modal>
  );
}

const pill = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 5, paddingVertical: 6, paddingHorizontal: 11, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' };
const pillText = { color: C.ink, fontFamily: F.medium, fontSize: 13 };

/** Editable reminder / event draft. Nothing is saved until you tap Save. */
function ItemDraft({ s, item, kind, onClose }: { s: NotesSession; item: ActionItem; kind: 'reminder' | 'calendar'; onClose: () => void }) {
  const base = item.dueISO ? new Date(`${item.dueISO}T09:00`) : (() => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d; })();
  const [title, setTitle] = useState(item.task);
  const [date, setDate] = useState(base.toISOString().slice(0, 10));
  const [time, setTime] = useState(base.toTimeString().slice(0, 5));
  const [err, setErr] = useState('');
  const save = async () => {
    const when = new Date(`${date}T${time}`);
    if (isNaN(when.getTime())) { setErr('Use a date like 2026-12-08 and a time like 09:00.'); return; }
    const notes = `From Alice notes: "${s.title}" (${new Date(s.started).toLocaleDateString()})${item.t !== undefined ? ` at ${fmtTime(item.t)}` : ''}${item.owner ? `. Owner: ${item.owner}` : ''}${item.dueText ? `. Said: "${item.dueText}"` : ''}`;
    try {
      if (kind === 'reminder') {
        const p = await Calendar.requestRemindersPermissions(); if (!p.granted) throw new Error('Allow Reminders for Alice in Settings.');
        const cal = await Calendar.getDefaultCalendarAsync().catch(() => null);
        const list = (await Calendar.getCalendarsAsync(Calendar.EntityTypes.REMINDER)).find((c) => c.allowsModifications) ?? cal;
        if (!list) throw new Error('No Reminders list found.');
        await Calendar.createReminderAsync(list.id, { title, dueDate: when, notes, alarms: [{ relativeOffset: 0 }] } as any);
      } else {
        const p = await Calendar.requestCalendarPermissions(); if (!p.granted) throw new Error('Allow Calendar for Alice in Settings.');
        const cal = (await Calendar.getDefaultCalendarAsync().catch(() => null)) ?? (await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)).find((c) => c.allowsModifications);
        if (!cal) throw new Error('No calendar found.');
        await Calendar.createEventAsync(cal.id, { title, startDate: when, endDate: new Date(when.getTime() + 30 * 60000), notes, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });
      }
      const n = s.notes; if (n?.actionItems) { item.done = kind; await updateNote(s.id, { notes: { ...n } }); }
      tick('success'); onClose();
    } catch (e: any) { setErr(String(e?.message ?? e)); }
  };
  const field = (label: string, v: string, set: (t: string) => void, ph?: string) => (
    <View style={{ gap: 4 }}>
      <Text style={{ color: C.sub, fontFamily: F.medium, fontSize: 13 }}>{label}</Text>
      <TextInput value={v} onChangeText={set} placeholder={ph} placeholderTextColor={C.faint} style={{ color: C.ink, fontFamily: F.regular, fontSize: 16, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: C.glassBorder }} />
    </View>
  );
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 }}>
        <Glass intensity={60} style={{ padding: 18, gap: 14, backgroundColor: 'rgba(12,14,34,0.92)' }}>
          <Text style={{ color: C.ink, fontFamily: F.semibold, fontSize: 18 }}>{kind === 'reminder' ? 'New reminder' : 'New calendar event'}</Text>
          {field('Title', title, setTitle)}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>{field('Date', date, setDate, 'YYYY-MM-DD')}</View>
            <View style={{ flex: 1 }}>{field('Time', time, setTime, 'HH:MM')}</View>
          </View>
          {item.dueText ? <Text style={S.dim}>In the recording: "{item.dueText}"{item.dueISO ? '' : ' (no exact date was given, so check this one)'}</Text> : <Text style={S.dim}>No due date was said; pick one.</Text>}
          {err ? <Text style={{ color: C.red, fontFamily: F.regular, fontSize: 14 }}>{err}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn style={{ flex: 1 }} kind="ghost" title="Cancel" onPress={onClose} />
            <Btn style={{ flex: 1 }} title="Save" onPress={save} />
          </View>
        </Glass>
      </View>
    </Modal>
  );
}
