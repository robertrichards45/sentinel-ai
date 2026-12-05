/**
 * Home: what's next today, and one-tap shortcuts that hand a request straight to Alice.
 */
import React, { useEffect, useState } from 'react';
import { AppState, Pressable, Text, View } from 'react-native';
import * as Calendar from 'expo-calendar';
import { C, F, Glass, Ionicons, tick } from '../ui';
import { requestAsk, setLook } from '../triggers';
import { startNotes } from '../notes';
import type { Tab } from '../../App';

type Ev = { id: string; title: string; start: Date; allDay: boolean; place?: string };

async function upcoming(): Promise<Ev[] | null> {
  try {
    const p = await Calendar.getCalendarPermissions();
    if (!p.granted) return null;
    const cals = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
    const now = new Date();
    const end = new Date(now); end.setHours(23, 59, 59, 999); end.setDate(end.getDate() + 1); // today and tomorrow
    const evs = await Calendar.listEvents(cals.map((c) => c.id), new Date(now.getFullYear(), now.getMonth(), now.getDate()), end);
    return evs
      .map((e) => ({ id: e.id, title: e.title || 'Untitled', start: new Date(e.startDate as any), allDay: !!e.allDay, place: e.location || undefined }))
      .filter((e) => e.allDay || e.start.getTime() > now.getTime() - 15 * 60_000)
      .sort((a, b) => a.start.getTime() - b.start.getTime())
      .slice(0, 3);
  } catch { return null; }
}

const isToday = (d: Date) => d.toDateString() === new Date().toDateString();
const timeOf = (e: Ev) => (e.allDay ? 'All day' : e.start.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));

function Shortcut({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={() => { tick('select'); onPress(); }} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => ({ flex: 1, transform: [{ scale: pressed ? 0.96 : 1 }] })}>
      <Glass radius={20} style={{ paddingVertical: 12, alignItems: 'center', gap: 6 }}>
        <Ionicons name={icon} size={20} color={C.ink} />
        <Text style={{ fontFamily: F.medium, fontSize: 12, color: C.sub }}>{label}</Text>
      </Glass>
    </Pressable>
  );
}

export function TodayCard({ go }: { go: (t: Tab) => void }) {
  const [evs, setEvs] = useState<Ev[] | null | undefined>(undefined);
  useEffect(() => {
    const load = () => upcoming().then(setEvs);
    load();
    const t = setInterval(load, 5 * 60_000);
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') load(); });
    return () => { clearInterval(t); sub.remove(); };
  }, []);
  const ask = (text: string) => { go('assist'); requestAsk(text); };

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Shortcut icon="sunny-outline" label="My day" onPress={() => ask("What's my day look like?")} />
        <Shortcut icon="eye-outline" label="Look" onPress={() => { go('assist'); setLook(true); }} />
        <Shortcut icon="mic-outline" label="Take notes" onPress={() => { go('memory'); startNotes('meeting'); }} />
        <Shortcut icon="musical-notes-outline" label="Music" onPress={() => ask('Play some music I like.')} />
      </View>

      <Glass style={{ padding: 16, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <Text style={{ fontFamily: F.semibold, fontSize: 17, color: C.ink }}>Up next</Text>
          <Text style={{ fontFamily: F.regular, fontSize: 13, color: C.faint }}>{new Date().toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })}</Text>
        </View>
        {evs === null ? (
          <Pressable onPress={async () => { await Calendar.requestCalendarPermissions().catch(() => null); upcoming().then(setEvs); }} accessibilityRole="button">
            <Text style={{ fontFamily: F.regular, fontSize: 15, color: C.sub }}>Let Alice see your calendar to show what's next. <Text style={{ color: C.violet, fontFamily: F.semibold }}>Allow</Text></Text>
          </Pressable>
        ) : evs === undefined ? null : evs.length === 0 ? (
          <Text style={{ fontFamily: F.regular, fontSize: 15, color: C.sub }}>Nothing on your calendar for the rest of today or tomorrow.</Text>
        ) : evs.map((e, i) => (
          <Pressable key={e.id} onPress={() => ask(`Tell me about "${e.title}" ${isToday(e.start) ? 'today' : 'tomorrow'}.`)} accessibilityRole="button"
            accessibilityLabel={`${e.title}, ${isToday(e.start) ? 'today' : 'tomorrow'} ${timeOf(e)}`}
            style={{ flexDirection: 'row', gap: 14, alignItems: 'center', paddingTop: i ? 12 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: 'rgba(255,255,255,0.07)' }}>
            <View style={{ width: 64 }}>
              <Text style={{ fontFamily: F.light, fontSize: 17, color: C.ink, letterSpacing: -0.3 }}>{timeOf(e)}</Text>
              <Text style={{ fontFamily: F.regular, fontSize: 11, color: isToday(e.start) ? C.mint : C.faint }}>{isToday(e.start) ? 'Today' : 'Tomorrow'}</Text>
            </View>
            <View style={{ width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: isToday(e.start) ? C.violet : 'rgba(255,255,255,0.15)' }} />
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ fontFamily: F.medium, fontSize: 15, color: C.ink }}>{e.title}</Text>
              {e.place ? <Text numberOfLines={1} style={{ fontFamily: F.regular, fontSize: 13, color: C.sub }}>{e.place}</Text> : null}
            </View>
          </Pressable>
        ))}
      </Glass>
    </View>
  );
}
