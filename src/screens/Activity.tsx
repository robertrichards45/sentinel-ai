/** "What did you do?": everything Alice did, newest first, grouped by day, with what came of it. */
import React, { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { activityList, onActivity } from '../activity';
import { byDay, type ActivityEntry } from '../activityCore';
import { C, F, Ionicons } from '../ui';

let opener: (() => void) | null = null;
export function openActivity() { opener?.(); }
const DOT: Record<ActivityEntry['outcome'], string> = { done: C.mint, failed: C.red, declined: C.amber, info: C.faint };

export function ActivityModal() {
  const inset = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<ActivityEntry[]>([]);
  const [showReads, setShowReads] = useState(false);
  useEffect(() => { opener = () => setOpen(true); return () => { opener = null; }; }, []);
  useEffect(() => { if (!open) return; const load = () => void activityList().then((l) => setItems([...l])); load(); return onActivity(load); }, [open]);
  const groups = byDay(items.filter((e) => showReads || e.outcome !== 'info'));
  return (
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
      <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: Math.max(inset.top, 14) }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingBottom: 8 }}>
          <Text style={{ flex: 1, color: C.ink, fontFamily: F.display, fontSize: 26 }}>Activity</Text>
          <Pressable onPress={() => setShowReads((v) => !v)} hitSlop={10} style={{ marginRight: 16 }}><Text style={{ color: C.lavender, fontFamily: F.semibold }}>{showReads ? 'Actions only' : 'Show lookups'}</Text></Pressable>
          <Pressable accessibilityLabel="Close activity" onPress={() => setOpen(false)} hitSlop={10}><Ionicons name="close" size={26} color={C.sub} /></Pressable>
        </View>
        <Text style={{ color: C.sub, fontFamily: F.regular, fontSize: 13, paddingHorizontal: 20, marginBottom: 8 }}>Everything Alice did for you. Kept on this phone.</Text>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 + inset.bottom, gap: 6 }}>
          {groups.length ? groups.map((g) => (
            <View key={g.day} style={{ gap: 6, marginTop: 10 }}>
              <Text style={{ color: C.sub, fontFamily: F.semibold, fontSize: 12, letterSpacing: 1.2 }}>{g.day.toUpperCase()}</Text>
              {g.items.map((e, i) => (
                <View key={e.at + ':' + i} style={{ flexDirection: 'row', gap: 12, backgroundColor: C.surface, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: C.glassBorder }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: DOT[e.outcome], marginTop: 6 }} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={{ color: C.ink, fontFamily: F.regular, fontSize: 14, lineHeight: 20 }}>{e.summary}</Text>
                    <Text style={{ color: C.faint, fontFamily: F.regular, fontSize: 12 }}>{new Date(e.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}{e.outcome === 'failed' ? ' · didn’t work' : e.outcome === 'declined' ? ' · cancelled' : ''}</Text>
                  </View>
                </View>
              ))}
            </View>
          )) : <Text style={{ color: C.sub, fontFamily: F.regular, textAlign: 'center', marginTop: 40 }}>Nothing yet.</Text>}
        </ScrollView>
      </View>
    </Modal>
  );
}
