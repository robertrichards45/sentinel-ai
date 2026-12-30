import { micExplainsBusy } from '../micState';
import React from 'react';
import { Pressable, ScrollView, Text, View, Alert } from 'react-native';
import { requestListen, requestAsk } from '../triggers';
import { glasses } from '../ble';
import { activeGlasses, bluetoothAudioName } from '../glasses/connector';
import { useGlasses, useMemory, useSettings } from '../hooks';
import { updateSettings } from '../settings';
import { Orb } from '../Orb';
import { Btn, C, Card, F, FeaturePanel, Glass, Ionicons, Line, Pill, S, Surface, Toggle, tick } from '../ui';
import type { Tab } from '../../App';
import { TodayCard } from './TodayCard';
import { AssignmentCard } from './AssignmentCard';
import { RosterCard } from './RosterCard';
import { openShiftRoster } from './ShiftRoster';
import { openLibrary } from './Library';
import { PHONE_SHORTCUT_STEPS } from '../phoneShortcutGuide';
import { CustomizeModal, ACTION_LABELS } from './Customize';
import { actionOrder } from '../themeCore';
import { openActivity } from './Activity';
import { NamesCard } from './NamesCard';
import { WatchtowerCard } from './WatchtowerCard';
import {PageWatchCard} from './PageWatchCard';
import {CouncilCard} from './CouncilCard';
import {CommandCenterCard} from './CommandCenterCard';
import {FilesModal} from './Files';
import {FormsModal} from './Forms';
import {RecallContactsModal} from './RecallContacts';
import {CommsAndAutomationsModal} from './CommsAndAutomations';
import { SetupCheck } from './SetupCheck';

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

export default function Home({ go, section, onSection, talkBeside = false, compact = false }: {
  go: (t: Tab) => void;
  section: HomeSection;
  onSection: (section: HomeSection) => void;
  talkBeside?: boolean;
  compact?: boolean;
}) {
  const g = useGlasses();
  const s = useSettings();
  const m = useMemory();
  const info = activeGlasses();
  const own = info.caps.dataLink; // G2: Alice's own data link; others: plain iPhone Bluetooth audio
  const [btName, setBtName] = React.useState<string | null>(null);
  const [filesOpen, setFilesOpen] = React.useState(false);
  const [formsOpen, setFormsOpen] = React.useState(false);
  const [contactsOpen, setContactsOpen] = React.useState(false);
  const [commsOpen, setCommsOpen] = React.useState(false);
  const scroll = React.useRef<React.ComponentRef<typeof ScrollView>>(null);
  React.useEffect(() => {
    if (own) return;
    const check = () => bluetoothAudioName().then(setBtName);
    check(); const t = setInterval(check, 5000); return () => clearInterval(t);
  }, [own]);
  const [label, color] = own ? (LINK[g.link] ?? ['Unknown', C.sub])
    : info.id === 'none' ? ['Phone only', C.sub]
    : btName ? [`${btName} connected`, C.mint] : ['Glasses not connected', C.sub];
  const talk=()=>{go('assist');requestListen();};
  const ask=(text:string)=>{go('assist');requestAsk(text);};
  const [customizeOpen, setCustomizeOpen] = React.useState(false);
  const [showAllActions, setShowAllActions] = React.useState(false);
  const ACTIONS:Record<string,{detail:string;icon:keyof typeof Ionicons.glyphMap;color:string;run:()=>void}>={
    roster:{detail:'Who is on, roles, leave',icon:'people-outline',color:C.violet,run:()=>openShiftRoster()},
    library:{detail:'Forms, Work, Home files',icon:'folder-open-outline',color:C.cyan,run:()=>openLibrary()},
    forms:{detail:'Alice fills it, you review',icon:'create-outline',color:C.mint,run:()=>ask('Help me fill out a form.')},
    briefing:{detail:'See what needs attention',icon:'calendar-outline',color:C.cyan,run:()=>ask('Give me my daily briefing.')},
    shiftreport:{detail:'Drafted from today, you review',icon:'document-text-outline',color:C.violet,run:()=>ask('Write my end-of-shift report.')},
    hours:{detail:'Balances and overtime',icon:'time-outline',color:C.amber,run:()=>ask('What are my leave and overtime balances?')},
    activity:{detail:'Everything Alice did',icon:'pulse-outline',color:C.mint,run:()=>openActivity()},
    pcfiles:{detail:'Browse computer documents',icon:'desktop-outline',color:C.lavender,run:()=>setFilesOpen(true)},
    plan:{detail:'Organize your next steps',icon:'list-outline',color:C.violet,run:()=>ask('Help me make a plan.')},
    memory:{detail:'Review saved information',icon:'bookmark-outline',color:C.mint,run:()=>go('memory')},
    media:{detail:'Photos and videos',icon:'images-outline',color:C.pink,run:()=>go('media')},
    contacts:{detail:'Private roster directory',icon:'call-outline',color:C.mint,run:()=>setContactsOpen(true)},
    comms:{detail:'Emails & iOS routines',icon:'options-outline',color:C.amber,run:()=>setCommsOpen(true)},
    phone:{detail:'Dark mode, Wi-Fi, Focus…',icon:'phone-portrait-outline',color:C.amber,run:()=>Alert.alert('iPhone settings by voice', PHONE_SHORTCUT_STEPS)},
  };
  const quickActions=actionOrder(s.homeOrder,s.homeHidden).map(id=>({title:ACTION_LABELS[id]??id,...ACTIONS[id]})).filter(a=>a.run);
  const connected = g.link === 'connected';
  const [warnedSince, setWarnedSince] = React.useState<number>();
  React.useEffect(() => {
    if (!own || !g.busy || !g.busySince || g.aiListening) return;
    const since = g.busySince;
    const timer = setTimeout(() => setWarnedSince(since), Math.max(0, 15_000 - (Date.now() - since)));
    return () => clearTimeout(timer);
  }, [own, g.busy, g.busySince, g.aiListening]);

  return (
    <ScrollView ref={scroll} style={S.screen} contentContainerStyle={[S.pad, compact && { paddingHorizontal: 10, gap: 12 }]} stickyHeaderIndices={[1]} keyboardShouldPersistTaps="handled">
      <FeaturePanel>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={{ color: C.lavender, fontFamily: F.semibold, fontSize: 12 }}>
              {new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
            </Text>
            <Text style={S.h1} accessibilityRole="header">{greeting()}.</Text>
            {s.privacyMode ? <Text style={S.dim}>Privacy mode is on</Text> : null}
            <SetupCheck />
          </View>
          <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Orb size={compact ? 40 : 54} />
          </View>
        </View>
        {!talkBeside ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Btn title="Talk to Alice" kind="accent" icon="mic-outline" style={{ flexGrow: 1 }} onPress={talk} />
          <Btn title="Type a message" icon="chatbubble-outline" kind="ghost" style={{ flexGrow: 1 }} onPress={() => go('assist')} />
        </View> : null}
      </FeaturePanel>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 3, padding: 4, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line, borderRadius: 20 }}>
        {SECTIONS.map(({ id, label: name, icon }) => {
          const selected = section === id;
          return (
            <Pressable key={id} accessibilityRole="tab" accessibilityLabel={name} accessibilityState={{ selected }} onPress={() => {
              if (selected) return;
              tick('select');
              onSection(id);
              scroll.current?.scrollTo({ y: 0, animated: false });
            }}
              style={({ pressed }) => ({ flexGrow: 1, flexBasis: compact ? '45%' : 62, minHeight: 50, gap: 3, alignItems: 'center', justifyContent: 'center', padding: 5, borderRadius: 15, borderWidth: 1, borderColor: selected ? C.focusLine : 'transparent', backgroundColor: selected ? C.surfaceRaised : 'transparent', opacity: pressed ? 0.75 : 1 })}>
              <Ionicons name={icon} size={18} color={selected ? C.lavender : C.sub} />
              <Text style={{ color: selected ? C.lavender : C.sub, fontFamily: F.semibold, fontSize: 12, textAlign: 'center' }}>{name}</Text>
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

      {/* Mount only the active section to avoid background timer churn and GPU BlurView overdraw (fixes RMXWWFS21X0P). */}
      {section === 'today' ? (
      <View style={{ gap: 16 }}>
        <TodayCard go={go} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Text accessibilityRole="header" style={[S.h2, { flex: 1 }]}>Quick actions</Text>
          {quickActions.length > 4 ? (
            <Pressable accessibilityRole="button" onPress={() => { tick('select'); setShowAllActions((v) => !v); }} hitSlop={10}>
              <Text style={{ color: C.cyan, fontFamily: F.semibold, fontSize: 13 }}>{showAllActions ? 'Show less' : `All ${quickActions.length}`}</Text>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" accessibilityLabel="Customize Home and colors" onPress={() => setCustomizeOpen(true)} hitSlop={10}><Text style={{ color: C.lavender, fontFamily: F.semibold, fontSize: 13 }}>Customize</Text></Pressable>
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          {(showAllActions ? quickActions : quickActions.slice(0, 4)).map(a => (
            <Pressable key={a.title} accessibilityRole="button" accessibilityLabel={a.title}
              onPress={() => { tick('select'); a.run(); }}
              style={({ pressed }) => ({ flexBasis: '46%', flexGrow: 1, minHeight: 82, opacity: pressed ? 0.72 : 1 })}>
              <Surface radius={18} style={{ flex: 1, padding: 14, gap: 6 }}>
                <Ionicons name={a.icon} color={a.color} size={20} />
                <Text numberOfLines={1} style={{ fontFamily: F.semibold, fontSize: 14, color: C.ink }}>{a.title}</Text>
                <Text numberOfLines={2} style={[S.dim, { fontSize: 12.5, lineHeight: 17 }]}>{a.detail}</Text>
              </Surface>
            </Pressable>
          ))}
        </View>
      </View>
      ) : null}
      {section === 'plan' ? (
      <View style={{ gap: 16 }}>
        <CommandCenterCard />
        <AssignmentCard />
        <NamesCard />
        <RosterCard />
      </View>
      ) : null}
      {section === 'tools' ? (
      <View style={{ gap: 16 }}>
        <WatchtowerCard />
        <PageWatchCard />
        <CouncilCard />
      </View>
      ) : null}
      {section === 'devices' ? (
      <View style={{ gap: 16 }}>
      <Btn title="Open settings" icon="options-outline" kind="ghost" onPress={() => go('settings')} />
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
      ) : null}
      <FilesModal visible={filesOpen} onClose={() => setFilesOpen(false)} />
      <CustomizeModal visible={customizeOpen} onClose={() => setCustomizeOpen(false)} />
      <FormsModal visible={formsOpen} onClose={() => setFormsOpen(false)} />
      <RecallContactsModal visible={contactsOpen} onClose={() => setContactsOpen(false)} />
      <CommsAndAutomationsModal visible={commsOpen} onClose={() => setCommsOpen(false)} />
    </ScrollView>
  );
}
