/**
 * Home: what's next today, and one-tap shortcuts that hand a request straight to Alice.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, Text, View } from 'react-native';
import * as Calendar from 'expo-calendar';
import { Btn, C, F, Glass, Ionicons, S, tick } from '../ui';
import { requestAsk, requestListen, setLook } from '../triggers';
import { CalendarManager } from './CalendarManager';
import type { Tab } from '../../App';
import { clockTime, clockDateTime, clockParts } from '../timeFormat';

type Ev = { id: string; title: string; start: Date; allDay: boolean; place?: string };
type Agenda = Ev[] | 'permission' | 'settings' | 'unavailable';

async function upcoming(): Promise<Agenda> {
  try {
    const p = await Calendar.getCalendarPermissions();
    if (!p.granted) return p.canAskAgain ? 'permission' : 'settings';
    const cals = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
    if (!cals.length) return [];
    const now = new Date();
    const end = new Date(now); end.setHours(23, 59, 59, 999); end.setDate(end.getDate() + 1); // today and tomorrow
    const evs = await Calendar.listEvents(cals, now, end);
    return evs
      .map((e) => ({ id: JSON.stringify([e.calendarId, e.id, e.startDate]), title: e.title || 'Untitled', start: new Date(e.startDate), allDay: !!e.allDay, place: e.location || undefined }))
      .filter((e) => Number.isFinite(e.start.getTime()) && (e.allDay || e.start.getTime() > now.getTime() - 15 * 60_000))
      .sort((a, b) => a.start.getTime() - b.start.getTime())
      .slice(0, 3);
  } catch { return 'unavailable'; }
}

const isToday = (d: Date) => d.toDateString() === new Date().toDateString();
const timeOf = (e: Ev) => (e.allDay ? 'All day' : clockTime(e.start));

function Shortcut({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={() => { tick('select'); onPress(); }} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => ({ flexGrow: 1, flexBasis: '45%', opacity: pressed ? 0.7 : 1 })}>
      <Glass radius={16} style={{ padding: 10, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Ionicons name={icon} size={20} color={C.mint} />
        <Text style={{ flex: 1, fontFamily: F.medium, fontSize: 14, color: C.ink }}>{label}</Text>
      </Glass>
    </Pressable>
  );
}

export function TodayCard({ go }: { go: (t: Tab) => void }) {
  const [evs, setEvs] = useState<Agenda>();
  const [managing, setManaging] = useState(false);
  const requests = useRef({ latest: 0 });
  const load = useCallback(() => {
    const pending = requests.current;
    const id = ++pending.latest;
    void upcoming().then(result => { if (id === pending.latest) setEvs(result); });
  }, []);
  useEffect(() => {
    const pending = requests.current;
    load();
    const t = setInterval(load, 5 * 60_000);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') load(); });
    return () => { pending.latest++; clearInterval(t); sub.remove(); };
  }, [load]);
  const ask = (text: string) => { go('assist'); requestAsk(text); };

  return (
    <View style={{ gap: 12 }}>
      <Glass style={{ padding: 16, gap: 12 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 6 }}>
          <Text style={S.h2} accessibilityRole="header">Up next</Text>
          <Text style={S.dim}>{new Date().toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}</Text>
        </View>
        {evs === 'permission' || evs === 'settings' ? (
          <>
            <Text style={S.dim}>Allow calendar access to see upcoming events here.</Text>
            {evs === 'settings'
              ? <Btn kind="ghost" title="Open phone settings" onPress={() => { void Linking.openSettings().catch(() => {}); }} />
              : <Btn kind="ghost" title="Allow calendar access" onPress={() => { void Calendar.requestCalendarPermissions().catch(() => null).then(load); }} />}
          </>
        ) : evs === 'unavailable' ? (
          <>
            <Text style={S.dim}>Couldn’t load your calendar.</Text>
            <Btn kind="ghost" title="Try again" onPress={load} />
          </>
        ) : evs === undefined ? <Text style={S.dim}>Loading calendar…</Text> : evs.length === 0 ? (
          <Text style={{ fontFamily: F.regular, fontSize: 15, color: C.sub }}>Nothing on your calendar for the rest of today or tomorrow.</Text>
        ) : evs.map((e, i) => (
          <View key={e.id} style={[S.row, { paddingLeft: 10, borderLeftWidth: 3, borderLeftColor: isToday(e.start) ? C.violet : C.line, marginTop: i ? 4 : 0 }]}>
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={[S.dim, { color: isToday(e.start) ? C.mint : C.sub }]}>{isToday(e.start) ? 'Today' : 'Tomorrow'} · {timeOf(e)}</Text>
              <Text style={S.body}>{e.title}</Text>
              {e.place ? <Text style={S.dim}>{e.place}</Text> : null}
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel={`Ask Alice about ${e.title}`}
              onPress={() => ask(`Tell me about "${e.title}" ${isToday(e.start) ? 'today' : 'tomorrow'}.`)}
              style={({ pressed }) => ({ width: 48, minHeight: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? '#342357' : C.glass })}>
              <Ionicons name="chatbubble-ellipses-outline" size={20} color={C.mint} />
            </Pressable>
          </View>
        ))}
        <Btn title="Manage calendar" kind="ghost" icon="calendar-outline" onPress={() => setManaging(true)} />
      </Glass>
      {managing && <CalendarManager close={() => setManaging(false)} changed={load} />}
      <Text style={S.h2} accessibilityRole="header">Quick actions</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Shortcut icon="sunny-outline" label="Ask about my day" onPress={() => ask("What's my day look like?")} />
        <Shortcut icon="eye-outline" label="Show Alice" onPress={() => { go('assist'); setLook(true); }} />
        <Shortcut icon="alarm-outline" label="Speak a reminder" onPress={() => { go('assist'); requestListen(); }} />
        <Shortcut icon="musical-notes-outline" label="Play music" onPress={() => ask('Play some music I like.')} />
      </View>
    </View>
  );
}
