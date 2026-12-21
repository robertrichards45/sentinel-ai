/** "Show me my shift roster": a full-screen, professional roster for a day. Real data only (work roster, saved
 *  lineup, regular crew, leave from the calendar). Tap a person to edit, add someone, swipe days, and approve or
 *  reject changes Alice proposes. Opened by voice (show_roster) or from Home. */
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import * as Calendar from 'expo-calendar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { roster } from '../roster';
import { REGULAR_SHIFT, type RosterEntry } from '../rosterCore';
import { localDate } from '../assignmentCore';
import { shiftRows, initials, type ShiftRow, type Proposal } from '../shiftViewCore';
import { C, F, Ionicons, tick } from '../ui';

type OpenRequest = { date?: string; roster?: string; proposals?: Proposal[] };
let opener: ((r: OpenRequest) => void) | null = null;
let pendingOpen: OpenRequest | null = null;
/** Opens the roster window (from voice or a button). */
export function openShiftRoster(r: OpenRequest = {}) { if (opener) opener(r); else pendingOpen = r; }

const ROLE_COLORS = [C.violet, C.cyan, C.mint, C.pink, C.amber];
const colorFor = (s: string) => ROLE_COLORS[[...s].reduce((n, ch) => n + ch.charCodeAt(0), 0) % ROLE_COLORS.length];
const shift = (date: string, days: number) => { const [y, m, d] = date.split('-').map(Number); return localDate(new Date(y, m - 1, d + days)); };
const pretty = (date: string) => { const [y, m, d] = date.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' }); };

export function ShiftRosterModal() {
  const inset = useSafeAreaInsets();
  const [req, setReq] = useState<OpenRequest | null>(null);
  const [date, setDate] = useState(localDate(new Date()));
  const [rows, setRows] = useState<ShiftRow[]>([]);
  const [rosterName, setRosterName] = useState('My shift');
  const [edit, setEdit] = useState<{ row?: ShiftRow; person: string; role: string; assignment: string } | null>(null);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [msg, setMsg] = useState('');
  const [fresh, setFresh] = useState(0);

  useEffect(() => { opener = (r) => { setReq(r); if (r.date) setDate(r.date); setProposals(r.proposals ?? []); setMsg(''); }; if (pendingOpen) { opener(pendingOpen); pendingOpen = null; } return () => { opener = null; }; }, []);
  useEffect(() => roster.onChange(() => setFresh((n) => n + 1)), []);
  useEffect(() => {
    if (!req) return;
    let live = true;
    (async () => {
      const [y, m, d] = date.split('-').map(Number);
      const from = new Date(y, m - 1, d), to = new Date(y, m - 1, d + 1);
      const list = await roster.list({ date, kind: 'work', query: req.roster }, 60);
      const lineup = (await roster.loadNames(REGULAR_SHIFT, date))?.names ?? null;
      const regular = (await roster.loadNames(REGULAR_SHIFT))?.names ?? null;
      let titles: string[] = [];
      try { const p = await Calendar.getCalendarPermissions(); if (p.granted) { const cals = await Calendar.getCalendars(Calendar.EntityTypes.EVENT); titles = (await Calendar.listEvents(cals, from, to)).map((e) => e.title ?? ''); } } catch {}
      if (!live) return;
      setRows(shiftRows(list.rows, lineup, regular, titles));
      setRosterName(req.roster || list.rows[0]?.roster || REGULAR_SHIFT);
    })().catch(() => setMsg('Couldn’t load the roster.'));
    return () => { live = false; };
  }, [req, date, fresh]);

  const close = () => { setReq(null); setEdit(null); };
  const saveEdit = async () => {
    if (!edit) return;
    const person = edit.person.trim(), role = edit.role.trim() || 'Crew';
    if (!person) { setMsg('Enter a name.'); return; }
    try {
      await roster.save({ kind: 'work', roster: rosterName, date, person, role, assignment: edit.assignment.trim() }, edit.row?.entry);
      tick('success'); setEdit(null); setMsg(`Saved ${person}.`);
    } catch (e: any) { setMsg(String(e?.message ?? e)); }
  };
  const removeRow = async (r: ShiftRow) => { if (!r.entry) { setMsg('That name comes from your saved crew list; edit it in Home → Names.'); return; } await roster.remove(r.entry); tick(); setEdit(null); setMsg(`Removed ${r.person} from ${pretty(date)}.`); };
  const applyProposal = async (p: Proposal) => {
    const row = rows.find((r) => r.person.toLowerCase() === p.person.toLowerCase());
    try {
      if (p.op === 'remove' && row) await removeRow(row);
      else await roster.save({ kind: 'work', roster: rosterName, date, person: row?.person ?? p.person, role: p.role ?? row?.role ?? 'Crew', assignment: p.assignment ?? row?.assignment ?? '' }, row?.entry);
      setProposals((ps) => ps.filter((x) => x !== p)); tick('success');
    } catch (e: any) { setMsg(String(e?.message ?? e)); }
  };

  const onDuty = rows.filter((r) => !r.onLeave).length, leave = rows.length - onDuty;
  return (
    <Modal visible={!!req} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: Math.max(inset.top, 14) }}>
        {/* Header */}
        <View style={{ paddingHorizontal: 20, paddingBottom: 14, borderBottomWidth: 1, borderColor: C.glassBorder }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={{ color: C.cyan, fontFamily: F.semibold, fontSize: 12, letterSpacing: 1.4 }}>{rosterName.toUpperCase()}</Text>
            <Pressable accessibilityRole="button" accessibilityLabel="Close roster" onPress={close} hitSlop={12}><Ionicons name="close" size={26} color={C.sub} /></Pressable>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6, gap: 12 }}>
            <Pressable accessibilityLabel="Previous day" onPress={() => setDate(shift(date, -1))} hitSlop={10}><Ionicons name="chevron-back" size={22} color={C.ink} /></Pressable>
            <Text style={{ flex: 1, color: C.ink, fontFamily: F.display, fontSize: 24 }}>{pretty(date)}</Text>
            <Pressable accessibilityLabel="Next day" onPress={() => setDate(shift(date, 1))} hitSlop={10}><Ionicons name="chevron-forward" size={22} color={C.ink} /></Pressable>
          </View>
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            {[[`${onDuty}`, 'On duty', C.mint], [`${leave}`, 'On leave', C.amber], [`${rows.length}`, 'Total', C.violet]].map(([n, l, c]) => (
              <View key={l} style={{ flex: 1, backgroundColor: C.surface, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: C.glassBorder }}>
                <Text style={{ color: c as string, fontFamily: F.displayBold, fontSize: 22 }}>{n}</Text>
                <Text style={{ color: C.sub, fontFamily: F.medium, fontSize: 12 }}>{l}</Text>
              </View>
            ))}
          </View>
        </View>

        <ScrollView contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 40 + inset.bottom }}>
          {proposals.length ? (
            <View style={{ backgroundColor: C.violetSoft, borderRadius: 16, padding: 14, gap: 8, borderWidth: 1, borderColor: C.violet }}>
              <Text style={{ color: C.lavender, fontFamily: F.semibold, fontSize: 14 }}>Alice suggests {proposals.length} change{proposals.length > 1 ? 's' : ''}</Text>
              {proposals.map((p, i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={{ flex: 1, color: C.ink, fontFamily: F.regular, fontSize: 14 }}>{p.op === 'add' ? 'Add' : p.op === 'remove' ? 'Remove' : 'Change'} {p.person}{p.role ? ` · ${p.role}` : ''}{p.assignment ? ` · ${p.assignment}` : ''}</Text>
                  <Pressable onPress={() => void applyProposal(p)} style={{ backgroundColor: C.mint, borderRadius: 10, paddingVertical: 6, paddingHorizontal: 10 }}><Text style={{ color: C.bg, fontFamily: F.semibold }}>Approve</Text></Pressable>
                  <Pressable onPress={() => setProposals((ps) => ps.filter((x) => x !== p))} style={{ borderRadius: 10, paddingVertical: 6, paddingHorizontal: 10, borderWidth: 1, borderColor: C.glassBorder }}><Text style={{ color: C.sub, fontFamily: F.semibold }}>Reject</Text></Pressable>
                </View>
              ))}
              {proposals.length > 1 ? <Pressable onPress={() => { void (async () => { for (const p of [...proposals]) await applyProposal(p); })(); }}><Text style={{ color: C.mint, fontFamily: F.semibold, textAlign: 'right' }}>Approve all</Text></Pressable> : null}
            </View>
          ) : null}

          {rows.length ? rows.map((r) => {
            const col = r.onLeave ? C.amber : colorFor(r.role || r.person);
            return (
              <Pressable key={r.person} accessibilityRole="button" accessibilityLabel={`Edit ${r.person}`} onPress={() => setEdit({ row: r, person: r.person, role: r.role, assignment: r.assignment })}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.surface, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: C.glassBorder, opacity: r.onLeave ? 0.75 : 1 }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: col + '33', borderWidth: 1.5, borderColor: col, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: col, fontFamily: F.displayBold, fontSize: 15 }}>{initials(r.person)}</Text>
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ color: C.ink, fontFamily: F.semibold, fontSize: 16 }}>{r.person}</Text>
                  <Text style={{ color: C.sub, fontFamily: F.regular, fontSize: 13 }} numberOfLines={1}>{[r.role, r.assignment].filter(Boolean).join(' · ') || (r.source === 'regular' ? 'Regular crew' : 'On the lineup')}</Text>
                </View>
                {r.onLeave ? <View style={{ backgroundColor: C.amber + '26', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4 }}><Text style={{ color: C.amber, fontFamily: F.semibold, fontSize: 11 }}>ON LEAVE</Text></View>
                  : r.role ? <View style={{ backgroundColor: col + '22', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4 }}><Text style={{ color: col, fontFamily: F.semibold, fontSize: 11 }}>{r.role.toUpperCase().slice(0, 14)}</Text></View> : null}
              </Pressable>
            );
          }) : <Text style={{ color: C.sub, fontFamily: F.regular, textAlign: 'center', marginTop: 30 }}>No one is saved for {pretty(date)}. Tap Add person, or tell Alice who's on.</Text>}

          <Pressable accessibilityRole="button" onPress={() => setEdit({ person: '', role: '', assignment: '' })} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 16, padding: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: C.focusLine }}>
            <Ionicons name="person-add-outline" size={18} color={C.lavender} /><Text style={{ color: C.lavender, fontFamily: F.semibold }}>Add person</Text>
          </Pressable>
          {msg ? <Text style={{ color: C.sub, fontFamily: F.regular, textAlign: 'center' }}>{msg}</Text> : null}
        </ScrollView>

        {edit ? (
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: C.surfaceRaised, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: 20 + inset.bottom, gap: 10, borderTopWidth: 1, borderColor: C.glassBorder }}>
            <Text style={{ color: C.ink, fontFamily: F.display, fontSize: 18 }}>{edit.row ? `Edit ${edit.row.person}` : 'Add person'}</Text>
            {([['person', 'Name'], ['role', 'Role (e.g. Supervisor, Patrol)'], ['assignment', 'Assignment or hours (e.g. Zone 2, 0600–1800)']] as const).map(([key, ph]) => (
              <TextInput key={key} value={edit[key]} onChangeText={(v) => setEdit({ ...edit, [key]: v })} placeholder={ph} placeholderTextColor={C.faint}
                style={{ color: C.ink, fontFamily: F.regular, fontSize: 16, backgroundColor: C.surface, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: C.glassBorder }} />
            ))}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable onPress={() => void saveEdit()} style={{ flex: 1, backgroundColor: C.violet, borderRadius: 14, padding: 14, alignItems: 'center' }}><Text style={{ color: '#fff', fontFamily: F.semibold }}>Save</Text></Pressable>
              {edit.row ? <Pressable onPress={() => void removeRow(edit.row!)} style={{ borderRadius: 14, padding: 14, alignItems: 'center', borderWidth: 1, borderColor: C.red }}><Text style={{ color: C.red, fontFamily: F.semibold }}>Remove</Text></Pressable> : null}
              <Pressable onPress={() => setEdit(null)} style={{ borderRadius: 14, padding: 14, alignItems: 'center', borderWidth: 1, borderColor: C.glassBorder }}><Text style={{ color: C.sub, fontFamily: F.semibold }}>Cancel</Text></Pressable>
            </View>
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
