/** Make Alice yours: app color theme (or your own color), orb style, and which Home shortcuts show, in what order. */
import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getSettings, updateSettings } from '../settings';
import { PALETTES, customPalette, actionOrder, moveAction, HOME_ACTIONS } from '../themeCore';
import { C, F, Ionicons, tick } from '../ui';

export const ACTION_LABELS: Record<string, string> = { roster: 'Shift roster', library: 'Library', forms: 'Fill a form', briefing: 'Daily briefing', shiftreport: 'End-of-shift report', hours: 'Leave & overtime', activity: 'Activity log', pcfiles: 'PC files', plan: 'Make a plan', memory: 'Memory', media: 'Photos & videos', contacts: 'Recall contacts', comms: 'Comms & phone', phone: 'Phone controls' };

export function CustomizeModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const inset = useSafeAreaInsets();
  const s = getSettings();
  const [order, setOrder] = useState<string[]>(actionOrder(s.homeOrder));
  const [hidden, setHidden] = useState<string[]>(s.homeHidden ?? []);
  const [custom, setCustom] = useState(s.customColor ?? '#');
  const saveLayout = (o: string[], h: string[]) => { setOrder(o); setHidden(h); void updateSettings({ homeOrder: o, homeHidden: h }); };
  const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: 10 };
  const sectionTitle = (t: string) => <Text style={{ color: C.sub, fontFamily: F.semibold, fontSize: 12, letterSpacing: 1.2, marginTop: 18 }}>{t.toUpperCase()}</Text>;
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg, paddingTop: Math.max(inset.top, 14) }}>
        <View style={[row, { paddingHorizontal: 20, paddingBottom: 8 }]}>
          <Text style={{ flex: 1, color: C.ink, fontFamily: F.display, fontSize: 26 }}>Customize</Text>
          <Pressable accessibilityLabel="Done" onPress={onClose} hitSlop={10}><Text style={{ color: C.lavender, fontFamily: F.semibold, fontSize: 16 }}>Done</Text></Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 + inset.bottom, gap: 10 }}>
          {sectionTitle('App colors')}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {PALETTES.map((p) => {
              const on = (s.palette ?? 'violet') === p.id;
              return (
                <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={p.name} onPress={() => { tick('select'); void updateSettings({ palette: p.id }); onClose(); }}
                  style={{ width: '30%', flexGrow: 1, padding: 12, borderRadius: 16, backgroundColor: C.surface, borderWidth: 1.5, borderColor: on ? p.primary : C.glassBorder, gap: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 4 }}>{[p.primary, p.secondary, p.text].map((c) => <View key={c} style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: c }} />)}</View>
                  <Text style={{ color: C.ink, fontFamily: F.medium, fontSize: 13 }}>{p.name}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={row}>
            <TextInput value={custom} onChangeText={setCustom} autoCapitalize="none" placeholder="#RRGGBB" placeholderTextColor={C.faint} maxLength={7}
              style={{ flex: 1, color: C.ink, fontFamily: F.regular, fontSize: 16, backgroundColor: C.surface, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: C.glassBorder }} />
            <Pressable onPress={() => { if (!customPalette(custom)) return; tick('success'); void updateSettings({ palette: 'custom', customColor: custom }); onClose(); }}
              style={{ backgroundColor: customPalette(custom)?.primary ?? C.surfaceRaised, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 16 }}><Text style={{ color: '#fff', fontFamily: F.semibold }}>Use my color</Text></Pressable>
          </View>

          {sectionTitle('Orb')}
          <View style={row}>
            {(['hud', 'classic'] as const).map((o) => {
              const on = (s.orbStyle ?? 'hud') === o;
              return <Pressable key={o} onPress={() => { tick('select'); void updateSettings({ orbStyle: o }); }} style={{ flex: 1, padding: 14, borderRadius: 14, backgroundColor: on ? C.violetSoft : C.surface, borderWidth: 1, borderColor: on ? C.violet : C.glassBorder }}>
                <Text style={{ color: C.ink, fontFamily: F.semibold }}>{o === 'hud' ? 'Holographic rings' : 'Classic glow'}</Text>
                <Text style={{ color: C.sub, fontFamily: F.regular, fontSize: 12 }}>{o === 'hud' ? 'Rotating HUD rings and ticks' : 'The original energy cloud'}</Text>
              </Pressable>;
            })}
          </View>

          {sectionTitle('Home shortcuts')}
          <Text style={{ color: C.sub, fontFamily: F.regular, fontSize: 13 }}>Move what matters most to the top. Hide what you don’t use.</Text>
          {[...order, ...HOME_ACTIONS.filter((a) => !order.includes(a))].map((id, i, all) => {
            const off = hidden.includes(id);
            return (
              <View key={id} style={[row, { backgroundColor: C.surface, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: C.glassBorder, opacity: off ? 0.5 : 1 }]}>
                <Text style={{ flex: 1, color: C.ink, fontFamily: F.medium, fontSize: 15 }}>{ACTION_LABELS[id] ?? id}</Text>
                <Pressable accessibilityLabel={`Move ${ACTION_LABELS[id]} up`} disabled={i === 0} onPress={() => saveLayout(moveAction(all, id, -1), hidden)} hitSlop={8}><Ionicons name="chevron-up" size={22} color={i === 0 ? C.faint : C.ink} /></Pressable>
                <Pressable accessibilityLabel={`Move ${ACTION_LABELS[id]} down`} disabled={i === all.length - 1} onPress={() => saveLayout(moveAction(all, id, 1), hidden)} hitSlop={8}><Ionicons name="chevron-down" size={22} color={i === all.length - 1 ? C.faint : C.ink} /></Pressable>
                <Pressable accessibilityLabel={off ? `Show ${ACTION_LABELS[id]}` : `Hide ${ACTION_LABELS[id]}`} onPress={() => saveLayout(all, off ? hidden.filter((x) => x !== id) : [...hidden, id])} hitSlop={8}><Ionicons name={off ? 'eye-off-outline' : 'eye-outline'} size={20} color={C.sub} /></Pressable>
              </View>
            );
          })}
        </ScrollView>
      </View>
    </Modal>
  );
}
