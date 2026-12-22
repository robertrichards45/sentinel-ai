/** Meeting mode: opens by itself when Alice starts taking notes ("I'm going into a meeting"). Alice stays silent;
 *  the screen shows a calm recording indicator, the meeting clock, the latest transcribed lines, and big controls:
 *  Mark moment, Pause/Resume, End meeting. Ending shows the finished minutes. Can be minimized; the banner stays. */
import React, { useEffect, useState } from 'react';
import { Animated, Easing, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { onMeetings, takingNotes, notesPaused, currentMeeting, meetingElapsed, markMoment, pauseNotes, resumeNotes, stopNotes, listMeetings, type Meeting } from '../meetingNotes';
import { meetingScreenVisible } from '../meetingCore';
import { C, F, Ionicons, tick } from '../ui';

const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(s % 60).padStart(2, '0'); };

export function MeetingModeModal() {
  const inset = useSafeAreaInsets();
  const [, render] = useState(0);
  const [minimized, setMinimized] = useState(false);
  const [finished, setFinished] = useState<Meeting | null>(null);
  const [ending, setEnding] = useState(false);
  const [dot] = useState(() => new Animated.Value(1));
  const live = takingNotes(), paused = notesPaused(), m = currentMeeting();

  useEffect(() => onMeetings(() => { render((n) => n + 1); if (takingNotes()) setFinished(null); }), []);
  useEffect(() => { if (!live) return; setMinimized(false); const t = setInterval(() => render((n) => n + 1), 1000); return () => clearInterval(t); }, [live]);
  useEffect(() => {
    if (!live || paused) { dot.setValue(1); return; }
    const a = Animated.loop(Animated.sequence([Animated.timing(dot, { toValue: 0.3, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true }), Animated.timing(dot, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.sin), useNativeDriver: true })]));
    a.start(); return () => a.stop();
  }, [live, paused, dot]);

  const end = async () => {
    setEnding(true); tick('success');
    const id = m?.id;
    try {
      await stopNotes().catch(() => '');
      const done = (await listMeetings().catch(() => [] as Meeting[])).find((x) => x.id === id) ?? null;
      setFinished(done);
    } finally { setEnding(false); }
  };
  const lines = (m?.segments ?? []).filter((s) => s.status === 'ok' && s.text.trim()).slice(-4);
  const visible = meetingScreenVisible({ live, ending, finished: !!finished, minimized });
  const backToAlice = () => { tick('select'); setFinished(null); setMinimized(true); };

  return (
    <Modal visible={visible} animationType="fade" presentationStyle="fullScreen" onRequestClose={backToAlice}>
      <View style={{ flex: 1, backgroundColor: '#03040A', paddingTop: Math.max(inset.top, 18), paddingBottom: Math.max(inset.bottom, 18), paddingHorizontal: 24 }}>
        {finished ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
              <Text style={{ flex: 1, color: C.mint, fontFamily: F.semibold, fontSize: 12, letterSpacing: 1.4 }}>MEETING MINUTES</Text>
              <Pressable accessibilityLabel="Close minutes" onPress={backToAlice} hitSlop={10}><Ionicons name="close" size={26} color={C.sub} /></Pressable>
            </View>
            <Text style={{ color: C.ink, fontFamily: F.display, fontSize: 24 }}>{finished.title}</Text>
            <Text style={{ color: C.sub, fontFamily: F.regular, marginTop: 4 }}>{new Date(finished.started).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}{finished.ended ? ` · ${clock(finished.ended - finished.started - (finished.pausedMs ?? 0))}` : ''}</Text>
            <ScrollView style={{ marginTop: 16 }} contentContainerStyle={{ gap: 14, paddingBottom: 20 }}>
              {finished.minutes ? (
                <>
                  <Section title="Summary"><Text style={body}>{finished.minutes.summary}</Text></Section>
                  {finished.minutes.decisions.length ? <Section title="Decisions">{finished.minutes.decisions.map((d, i) => <Text key={i} style={body}>• {d}</Text>)}</Section> : null}
                  {finished.minutes.actionItems.length ? <Section title="Action items">{finished.minutes.actionItems.map((a, i) => (
                    <View key={i} style={{ flexDirection: 'row', gap: 10 }}><Ionicons name="square-outline" size={18} color={C.mint} /><Text style={[body, { flex: 1 }]}>{a.task}{a.owner ? <Text style={{ color: C.cyan }}>{`  ${a.owner}`}</Text> : null}{a.due ? <Text style={{ color: C.amber }}>{`  due ${a.due}`}</Text> : null}</Text></View>
                  ))}</Section> : null}
                  {finished.minutes.unresolved.length ? <Section title="Open questions">{finished.minutes.unresolved.map((u, i) => <Text key={i} style={body}>• {u}</Text>)}</Section> : null}
                </>
              ) : <Text style={body}>{finished.summary || 'The transcript is saved. Minutes weren’t available.'}</Text>}
              <Text style={{ color: C.faint, fontFamily: F.regular, fontSize: 13 }}>Saved in Memory → Meetings. Say “export my last meeting” to share it, or “track the action items” to make them assignments.</Text>
            </ScrollView>
            <View style={{ flexDirection: 'row' }}><Control icon="chatbubble-ellipses-outline" label="Back to Alice" color={C.mint} onPress={backToAlice} /></View>
          </>
        ) : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Animated.View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: paused ? C.amber : C.red, opacity: dot, marginRight: 8 }} />
              <Text style={{ flex: 1, color: paused ? C.amber : C.red, fontFamily: F.semibold, fontSize: 12, letterSpacing: 1.4 }}>{ending ? 'WRITING MINUTES' : paused ? 'PAUSED' : 'RECORDING'}</Text>
              <Pressable accessibilityLabel="Minimize meeting mode" onPress={() => setMinimized(true)} hitSlop={10}><Ionicons name="chevron-down" size={26} color={C.sub} /></Pressable>
            </View>
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10 }}>
              <Text style={{ color: C.sub, fontFamily: F.medium, fontSize: 15 }} numberOfLines={1}>{m?.title ?? 'Meeting'}</Text>
              <Text style={{ color: C.ink, fontFamily: F.light, fontSize: 72, fontVariant: ['tabular-nums'] }}>{clock(meetingElapsed())}</Text>
              <Text style={{ color: C.faint, fontFamily: F.regular, fontSize: 13 }}>Alice is silent and taking notes{m?.marks?.length ? ` · ${m.marks.length} marked` : ''}</Text>
              <View style={{ alignSelf: 'stretch', marginTop: 24, gap: 8, minHeight: 120 }}>
                {lines.length ? lines.map((l) => <Text key={l.sequence} style={{ color: C.sub, fontFamily: F.regular, fontSize: 14, lineHeight: 20 }} numberOfLines={3}>{l.text.trim()}</Text>)
                  : <Text style={{ color: C.faint, fontFamily: F.regular, fontSize: 13, textAlign: 'center' }}>Notes appear here every couple of minutes.</Text>}
              </View>
            </View>
            {ending ? (
              <View style={{ flexDirection: 'row' }}><Control icon="chatbubble-ellipses-outline" label="Back to Alice (minutes keep writing)" color={C.mint} onPress={backToAlice} /></View>
            ) : <View style={{ flexDirection: 'row', gap: 12 }}>
              <Control icon="bookmark-outline" label="Mark moment" color={C.cyan} onPress={() => { tick('select'); markMoment(); }} disabled={ending || paused} />
              <Control icon={paused ? 'play' : 'pause'} label={paused ? 'Resume' : 'Pause'} color={C.amber} onPress={() => { tick('select'); void (paused ? resumeNotes() : pauseNotes()); }} disabled={ending} />
              <Control icon="stop" label="End meeting" color={C.red} onPress={() => void end()} disabled={ending} />
            </View>}
          </>
        )}
      </View>
    </Modal>
  );
}
const body = { color: C.ink, fontFamily: F.regular, fontSize: 15, lineHeight: 22 } as const;
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <View style={{ gap: 6 }}><Text style={{ color: C.sub, fontFamily: F.semibold, fontSize: 12, letterSpacing: 1.2 }}>{title.toUpperCase()}</Text>{children}</View>;
}
function Control({ icon, label, color, onPress, disabled }: { icon: keyof typeof Ionicons.glyphMap; label: string; color: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({ flex: 1, alignItems: 'center', gap: 8, paddingVertical: 16, borderRadius: 20, backgroundColor: color + '1F', borderWidth: 1, borderColor: color + '66', opacity: disabled ? 0.4 : pressed ? 0.7 : 1 })}>
      <Ionicons name={icon} size={26} color={color} />
      <Text style={{ color: C.ink, fontFamily: F.semibold, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
}
