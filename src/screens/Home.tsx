import { micExplainsBusy } from '../micState';
import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { glasses } from '../ble';
import { activeGlasses, bluetoothAudioName } from '../glasses/connector';
import { useGlasses, useMemory, useSettings } from '../hooks';
import { updateSettings } from '../settings';
import { Orb } from '../Orb';
import { Btn, C, Card, F, Glass, Ionicons, Line, Pill, S, Toggle, tick } from '../ui';
import type { Tab } from '../../App';
import { TodayCard } from './TodayCard';
import { AssignmentCard } from './AssignmentCard';
import { WatchtowerCard } from './WatchtowerCard';
import {PageWatchCard} from './PageWatchCard';
import {CouncilCard} from './CouncilCard';
import {CommandCenterCard} from './CommandCenterCard';

const LINK: Record<string, [string, string]> = {
  connected: ['Glasses connected', C.mint], connecting: ['Connecting…', C.amber], scanning: ['Looking for your glasses…', C.amber],
  idle: ['Glasses not connected', C.sub], 'bluetooth-off': ['Bluetooth is off', C.red], error: ['Glasses not found', C.red],
};

const SECTIONS = [
  { id: 'today', label: 'Today', icon: 'calendar-outline' },
  { id: 'plan', label: 'Plan', icon: 'list-outline' },
  { id: 'tools', label: 'Tools', icon: 'grid-outline' },
  { id: 'devices', label: 'Devices', icon: 'glasses-outline' },
] as const;
export type HomeSection = typeof SECTIONS[number]['id'];

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function Home({ go, section, onSection, talkBeside = false }: {
  go: (t: Tab) => void;
  section: HomeSection;
  onSection: (section: HomeSection) => void;
  talkBeside?: boolean;
}) {
  const g = useGlasses();
  const s = useSettings();
  const m = useMemory();
  const info = activeGlasses();
  const own = info.caps.dataLink; // G2: Alice's own data link; others: plain iPhone Bluetooth audio
  const [btName, setBtName] = React.useState<string | null>(null);
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  React.useEffect(() => {
    if (own) return;
    const check = () => bluetoothAudioName().then(setBtName);
    check(); const t = setInterval(check, 5000); return () => clearInterval(t);
  }, [own]);
  const [label, color] = own ? (LINK[g.link] ?? ['Unknown', C.sub])
    : info.id === 'none' ? ['Phone only', C.sub]
    : btName ? [`${btName} connected`, C.mint] : ['Glasses not connected', C.sub];
  const connected = g.link === 'connected';
  const [warnedSince, setWarnedSince] = React.useState<number>();
  React.useEffect(() => {
    if (!own || !g.busy || !g.busySince || g.aiListening) return;
    const since = g.busySince;
    const timer = setTimeout(() => setWarnedSince(since), Math.max(0, 15_000 - (Date.now() - since)));
    return () => clearTimeout(timer);
  }, [own, g.busy, g.busySince, g.aiListening]);

  return (
    <ScrollView ref={scroll} style={S.screen} contentContainerStyle={S.pad} stickyHeaderIndices={[1]} keyboardShouldPersistTaps="handled">
      <Glass style={{ padding: 16, gap: 10, backgroundColor: '#20183E' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={S.h1} accessibilityRole="header">{greeting()}.</Text>
            <Text style={S.dim}>{s.privacyMode ? 'Privacy mode is on' : 'Your calendar and quick actions'}</Text>
          </View>
          <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Orb size={54} />
          </View>
        </View>
        {!talkBeside ? <Btn title="Talk to Alice" icon="mic-outline" onPress={() => go('assist')} /> : null}
      </Glass>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, backgroundColor: C.bg, borderRadius: 16 }}>
        {SECTIONS.map(({ id, label: name, icon }) => {
          const selected = section === id;
          return (
            <Pressable key={id} accessibilityRole="tab" accessibilityLabel={name} accessibilityState={{ selected }} onPress={() => {
              if (selected) return;
              tick('select');
              onSection(id);
              scroll.current?.scrollTo({ y: 0, animated: false });
            }}
              style={({ pressed }) => ({ flexGrow: 1, flexBasis: 65, minHeight: 52, gap: 3, alignItems: 'center', justifyContent: 'center', padding: 5, borderRadius: 15, borderWidth: 1, borderColor: selected ? C.violet : C.line, backgroundColor: selected ? '#342357' : C.glass, opacity: pressed ? 0.75 : 1 })}>
              <Ionicons name={icon} size={18} color={selected ? C.ink : C.sub} />
              <Text style={{ color: selected ? C.ink : C.sub, fontFamily: F.semibold, fontSize: 12, textAlign: 'center' }}>{name}</Text>
            </Pressable>
          );
        })}
      </View>

      {own && g.busy && !g.aiListening && warnedSince !== undefined && warnedSince === g.busySince && !micExplainsBusy() ? (
        <Card tone="alert">
          <View style={S.row}><Ionicons name="radio-button-on" size={18} color={C.red} /><Text style={[S.h2, { flex: 1, color: C.red }]}>Glasses camera may be recording</Text></View>
          <Text style={S.dim}>Wait until recording stops before connecting the glasses to USB.</Text>
        </Card>
      ) : null}

      {/* Keep opened sections mounted so switching away preserves drafts and review state. */}
      <View style={{ display: section === 'today' ? 'flex' : 'none' }}><TodayCard go={go} /></View>
      <View style={{ display: section === 'plan' ? 'flex' : 'none', gap: 16 }}>
        <CommandCenterCard />
        <AssignmentCard />
      </View>
      <View style={{ display: section === 'tools' ? 'flex' : 'none', gap: 16 }}>
        <WatchtowerCard />
        <PageWatchCard />
        <CouncilCard />
      </View>
      <View style={{ display: section === 'devices' ? 'flex' : 'none', gap: 16 }}>
      <View style={[S.row, { flexWrap: 'wrap' }]}>
        <Pill dot text={label} color={color} />
        {own && g.heartbeat !== undefined ? <Pill dot text={`${g.heartbeat}%`} color={g.heartbeat <= s.lowBatteryAlert ? C.red : C.mint} /> : null}
      </View>
      <View style={S.row}>
        {own ? <Pressable style={{ flex: 1 }} onPress={() => go('media')} accessibilityRole="button" accessibilityLabel="Photos and videos">
          <Glass style={{ padding: 16, gap: 4 }}>
            <Ionicons name="images" size={20} color={C.pink} />
            <Text style={{ fontFamily: F.displayBold, fontSize: 28, color: C.ink }}>{g.mediaCount ?? '–'}</Text>
            <Text style={S.dim}>{g.newMediaSinceImport ? `${g.newMediaSinceImport} new to import` : 'photos & videos'}</Text>
          </Glass>
        </Pressable> : null}
        <Pressable style={{ flex: 1 }} onPress={() => go('memory')} accessibilityRole="button" accessibilityLabel="Memory">
          <Glass style={{ padding: 16, gap: 4 }}>
            <Ionicons name="bookmark" size={20} color={C.cyan} />
            <Text style={{ fontFamily: F.displayBold, fontSize: 28, color: C.ink }}>{m.facts.length}</Text>
            <Text style={S.dim}>things Alice remembers</Text>
          </Glass>
        </Pressable>
      </View>

      {!own ? (
        <Card title={info.name}>
          <Text style={S.dim}>{info.id === 'none' ? 'Alice uses this phone’s speaker, microphone and camera.' : btName ? `Alice talks through ${btName}. Open Talk or say “Hey Alice” when enabled.` : 'Connect the glasses in your phone’s Bluetooth settings to use them with Alice.'}</Text>
          {info.comingSoon ? <Text style={[S.dim, { color: C.amber }]}>{info.comingSoon}</Text> : null}
          <Btn kind="ghost" icon="swap-horizontal-outline" title="Change glasses" onPress={() => updateSettings({ glassesModel: '' })} />
        </Card>
      ) : null}
      {own ? <Card title="Glasses">
        <Line label="Clock" value={g.clockSkewSec === undefined ? '–' : Math.abs(g.clockSkewSec) > 120 ? `${Math.round(g.clockSkewSec / 60)} min off` : 'Correct'}
          valueStyle={g.clockSkewSec !== undefined && Math.abs(g.clockSkewSec) > 120 ? { color: C.amber } : undefined} />
        <Line label="Wi-Fi name" value={g.ssid ?? '–'} />
        {g.linkDetail && !connected ? <Text style={S.dim}>{g.linkDetail}</Text> : null}
        {!connected ? <Text style={S.dim}>Close Wheat Pro first. The glasses only talk to one app at a time.</Text> : null}
        {connected
          ? <Btn kind="ghost" icon="close-circle-outline" title="Disconnect" onPress={() => glasses.disconnect()} />
          : <Btn icon="glasses-outline" title="Connect glasses" onPress={() => glasses.connect().catch(() => {})} />}
      </Card> : null}

      <Card title="Privacy">
        <Toggle label="Privacy mode" hint="Pauses all AI. Nothing leaves this iPhone." value={s.privacyMode} onChange={(v) => updateSettings({ privacyMode: v })} />
        <Toggle label="Announce photos and video" hint={'Alice says "Photo saved" after a photo and "Recording video" when a video starts.'} value={s.announceRecording} onChange={(v) => updateSettings({ announceRecording: v })} />
      </Card>
      </View>
    </ScrollView>
  );
}
