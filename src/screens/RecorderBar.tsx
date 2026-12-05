/** Shown on every screen while Take Notes is recording or paused: time, microphone, Pause/Resume, Stop. */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, Text, View } from 'react-native';
import { C, F, Glass, Ionicons, tick } from '../ui';
import { currentNotes, elapsedSec, onNotes, pauseNotes, resumeNotes, stopNotes } from '../notes';
import { fmtTime } from '../notesCore';
import { speak } from '../voice';
import { getSettings } from '../settings';

export function RecorderBar() {
  const [, setN] = useState(0);
  useEffect(() => { const off = onNotes(() => setN((n) => n + 1)); const t = setInterval(() => setN((n) => n + 1), 1000); return () => { off(); clearInterval(t); }; }, []);
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const a = Animated.loop(Animated.sequence([Animated.timing(pulse, { toValue: 0.25, duration: 700, useNativeDriver: true }), Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: true })]));
    a.start(); return () => a.stop();
  }, []);
  const s = currentNotes();
  if (!s) return null;
  const rec = s.status === 'recording';
  const last = s.events[s.events.length - 1];
  const say = (t: string) => { if (getSettings().notesSpeak) speak(t).catch(() => {}); };
  const btn = (label: string, icon: keyof typeof Ionicons.glyphMap, color: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => { tick(); onPress(); }}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 16, backgroundColor: color, transform: [{ scale: pressed ? 0.95 : 1 }] })}>
      <Ionicons name={icon} size={15} color="#fff" /><Text style={{ color: '#fff', fontFamily: F.semibold, fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
  return (
    <Glass radius={22} intensity={55} style={{ paddingVertical: 10, paddingHorizontal: 14, gap: 6, backgroundColor: 'rgba(10,12,30,0.78)', borderColor: rec ? 'rgba(255,92,122,0.45)' : 'rgba(255,190,92,0.45)' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Animated.View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: rec ? C.red : C.amber, opacity: rec ? pulse : 1 }} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.ink, fontFamily: F.semibold, fontSize: 14 }} numberOfLines={1}>
            {rec ? (s.mode === 'quick' ? 'Recording note' : 'Recording') : 'Paused'} · <Text style={{ fontVariant: ['tabular-nums'] }}>{fmtTime(elapsedSec())}</Text>
          </Text>
          <Text style={{ color: C.sub, fontFamily: F.regular, fontSize: 12 }} numberOfLines={1}>{s.input}</Text>
        </View>
        {rec ? btn('Pause', 'pause', 'rgba(255,255,255,0.14)', () => pauseNotes())
          : btn('Resume', 'play', C.violet, () => resumeNotes().then(say))}
        {btn('Stop', 'stop', C.red, () => stopNotes().then(say))}
      </View>
      {!rec && s.pausedByInterruption && last ? <Text style={{ color: C.amber, fontFamily: F.regular, fontSize: 12 }}>{last.what}</Text> : null}
      {rec && last && Date.now() - last.at < 15000 ? <Text style={{ color: C.amber, fontFamily: F.regular, fontSize: 12 }}>{last.what}</Text> : null}
    </Glass>
  );
}
