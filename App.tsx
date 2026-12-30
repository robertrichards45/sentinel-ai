import React, { useEffect, useState } from 'react';
import { Alert, Animated, Easing, Linking, Pressable, Text, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
// Only the weights Alice uses (the package index would bundle every weight).
import { Sora_300Light } from '@expo-google-fonts/sora/300Light';
import { Sora_600SemiBold } from '@expo-google-fonts/sora/600SemiBold';
import { Sora_700Bold } from '@expo-google-fonts/sora/700Bold';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import Home, { type HomeSection } from './src/screens/Home';
import Assist from './src/screens/Assist';
import Media from './src/screens/Media';
import Memory from './src/screens/Memory';
import { ActionReview } from './src/screens/ActionReview';
import Settings from './src/screens/Settings';
import { loadSettings } from './src/settings';
import { memory } from './src/memory';
import { loadModes } from './src/modeStore';
import { glasses } from './src/ble';
import { useGlasses } from './src/hooks';
import { onGlassesButton } from './src/glassesState';
import { requestListen, isTalkLink, onWake, parseAliceLink } from './src/triggers';
import { readThis } from './src/readAloud';
import { ALICE_TRAINING_LINK } from './src/repwrightCore';
import * as Calendar from 'expo-calendar';
import { speakRecap, recapReady } from './src/recap';
import { morningBriefingReady, onBriefingTap } from './src/morningBriefing';
import { speak } from './src/voice';
import './src/catchUp';
import './src/selfRepair';
import { wakeWordReady } from './src/wakeWord';
import { Onboarding } from './src/screens/Onboarding';
import { Tour } from './src/screens/Tour';
import { checkUpdated } from './src/whatsNew';
import { startAutoUpdates } from './src/otaUpdates';
import { onTour } from './src/triggers';
import { startGlasses, activeGlasses as glassesInfoActive } from './src/glasses/connector';
import { maybeHeadsUp } from './src/headsUp';
import { ShiftRosterModal } from './src/screens/ShiftRoster';
import { paletteFor, customPalette } from './src/themeCore';
import { applyPalette } from './src/ui';
import { LibraryModal } from './src/screens/Library';
import { MeetingModeModal } from './src/screens/MeetingMode';
import { ActivityModal } from './src/screens/Activity';
import { startWeeklyBackup } from './src/weeklyBackup';
import { startSync } from './src/syncClient';
import { startHeadsUps } from './src/arrivalAlerts';
import { startShiftWidget } from './src/widgetData';
import { openShiftRoster } from './src/screens/ShiftRoster';
import {startWatchReviews} from './src/watchSchedule';
import {startPageWatchScheduler} from './src/pageWatch';
import { getSettings, onSettings, updateSettings } from './src/settings';
import './src/headsUp';
import './src/learn';
import './src/navigation'; // registers the background directions task at startup
import { ActivityBanner } from './src/ActivityBanner';
import { setHealthUrl, checkNet } from './src/netState';
import { healthUrl } from './src/ai';
import { live, LiveState } from './src/live';
import './src/glassesVoice'; // glasses microphone -> Alice, app-wide
import { Backdrop, Orb } from './src/Orb';
import { C, F, Glass, Ionicons, ThemeContext, tick } from './src/ui';
import { askForNotificationsOnce } from './src/notifyPermission';
import { useLayout, knownFoldable } from './src/layout';

type IconName = keyof typeof Ionicons.glyphMap;
export type Tab = 'home' | 'assist' | 'media' | 'memory' | 'settings';
const TABS: { id: Tab; label: string; icon: IconName; iconOn: IconName }[] = [
  { id: 'home', label: 'Home', icon: 'sparkles-outline', iconOn: 'sparkles' },
  { id: 'assist', label: 'Talk', icon: 'mic-outline', iconOn: 'mic' },
  { id: 'media', label: 'Media', icon: 'images-outline', iconOn: 'images' },
  { id: 'memory', label: 'Memory', icon: 'bookmark-outline', iconOn: 'bookmark' },
  { id: 'settings', label: 'Settings', icon: 'options-outline', iconOn: 'options' },
];

/** Floating frosted-glass tab bar. The active tab gets a violet glow. */
function TabBar({ tab, setTab }: { tab: Tab; setTab: (t: Tab) => void }) {
  const g = useGlasses();
  const [ls, setLs] = useState<LiveState>(live.state);
  useEffect(() => live.subscribe({ state: (st) => setLs(st) }), []);
  const talking = ls !== 'off' && ls !== 'error';
  const inset = useSafeAreaInsets();
  // The highlight glides to the tab you pick.
  const [w, setW] = useState(0);
  const idx = Math.max(0, TABS.findIndex((t) => t.id === tab));
  const slide = React.useRef(new Animated.Value(idx)).current;
  useEffect(() => { Animated.spring(slide, { toValue: idx, useNativeDriver: true, speed: 18, bounciness: 6 }).start(); }, [idx]);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 14, right: 14, bottom: Math.max(inset.bottom, 12) }}>
      <Glass radius={30} intensity={50} style={{ flexDirection: 'row', paddingVertical: 8, paddingHorizontal: 6, backgroundColor: 'rgba(10,12,30,0.55)' }}>
        <View onLayout={(e) => setW(e.nativeEvent.layout.width)} pointerEvents="none" style={{ position: 'absolute', left: 6, right: 6, top: 6, bottom: 6 }}>
          {w ? <Animated.View style={{ position: 'absolute', top: 0, bottom: 0, width: w / TABS.length, borderRadius: 22, backgroundColor: 'rgba(140,107,255,0.22)', borderWidth: 1, borderColor: 'rgba(140,107,255,0.35)', transform: [{ translateX: slide.interpolate({ inputRange: [0, TABS.length - 1], outputRange: [0, (w / TABS.length) * (TABS.length - 1)] }) }] }} /> : null}
        </View>
        {TABS.map((t) => {
          const on = tab === t.id;
          const badge = t.id === 'assist' && talking ? C.mint : t.id === 'home' ? (g.busy ? C.red : g.link === 'connected' ? C.mint : undefined) : t.id === 'media' && g.newMediaSinceImport ? C.pink : undefined;
          return (
            <Pressable key={t.id} accessibilityRole="tab" accessibilityLabel={t.label} accessibilityState={{ selected: on }} accessibilityHint={t.id === 'assist' ? 'Open the conversation screen' : undefined} onPress={() => { if (!on) tick('select'); setTab(t.id); }}
              style={{ flex: 1, alignItems: 'center', paddingVertical: 6, minHeight: 48, gap: 4 }}>
              <View style={on ? { shadowColor: C.violet, shadowOpacity: 1, shadowRadius: 10, shadowOffset: { width: 0, height: 0 } } : undefined}>
                <Ionicons name={on ? t.iconOn : t.icon} size={23} color={on ? C.ink : C.sub} />
                {badge ? <View style={{ position: 'absolute', right: -5, top: -3, width: 9, height: 9, borderRadius: 5, backgroundColor: badge, shadowColor: badge, shadowOpacity: 1, shadowRadius: 5, shadowOffset: { width: 0, height: 0 } }} /> : null}
              </View>
              <Text style={{ fontSize: 12, fontFamily: on ? F.semibold : F.regular, color: on ? C.ink : C.sub }}>{t.label}</Text>
            </Pressable>
          );
        })}
      </Glass>
    </View>
  );
}

/**
 * Unfolded: a slim vertical rail on the left edge (where the thumb rests when holding an open foldable),
 * like Apple's own apps on iPhone Duo. When Talk has its own column, it isn't repeated in the rail.
 */
function Rail({ tab, setTab, showTalk, width }: { tab: Tab; setTab: (t: Tab) => void; showTalk: boolean; width: number }) {
  const g = useGlasses();
  const [ls, setLs] = useState<LiveState>(live.state);
  useEffect(() => live.subscribe({ state: (st) => setLs(st) }), []);
  const talking = ls !== 'off' && ls !== 'error';
  return (
    <View style={{ width, alignItems: 'center', justifyContent: 'center', paddingVertical: 12 }}>
      <Glass radius={26} intensity={45} style={{ paddingVertical: 9, paddingHorizontal: width < 75 ? 2 : 8, gap: 6, backgroundColor: C.surface }}>
        {TABS.filter((t) => showTalk || t.id !== 'assist').map((t) => {
          const on = tab === t.id;
          const badge = t.id === 'assist' && talking ? C.mint : t.id === 'home' ? (g.busy ? C.red : g.link === 'connected' ? C.mint : undefined) : t.id === 'media' && g.newMediaSinceImport ? C.pink : undefined;
          return (
            <Pressable key={t.id} accessibilityRole="tab" accessibilityLabel={t.label} accessibilityState={{ selected: on }} onPress={() => { if (!on) tick('select'); setTab(t.id); }}
              style={{ width: width < 75 ? 50 : 62, minHeight: 52, alignItems: 'center', justifyContent: 'center', paddingVertical: 7, gap: 3, borderRadius: 18, backgroundColor: on ? C.surfaceRaised : 'transparent' }}>
              <View style={on ? { shadowColor: C.violet, shadowOpacity: 1, shadowRadius: 10, shadowOffset: { width: 0, height: 0 } } : undefined}>
                <Ionicons name={on ? t.iconOn : t.icon} size={23} color={on ? C.ink : C.sub} />
                {badge ? <View style={{ position: 'absolute', right: -5, top: -3, width: 9, height: 9, borderRadius: 5, backgroundColor: badge }} /> : null}
              </View>
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ fontSize: width < 75 ? 10 : 12, fontFamily: on ? F.semibold : F.regular, color: on ? C.lavender : C.sub }}>{t.label}</Text>
            </Pressable>
          );
        })}
      </Glass>
    </View>
  );
}

class ScreenErrorBoundary extends React.Component<{ children: React.ReactNode }, { err: string | null }> {
  state = { err: null as string | null };
  static getDerivedStateFromError(error: unknown) { return { err: String((error as Error)?.message || error || 'Unexpected error').slice(0, 200) }; }
  render() {
    if (!this.state.err) return this.props.children;
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14 }}>
        <Ionicons name="alert-circle-outline" size={38} color={C.amber} />
        <Text style={{ color: C.ink, fontFamily: F.display, fontSize: 20, textAlign: 'center' }}>This screen hit a snag</Text>
        <Text style={{ color: C.sub, fontFamily: F.regular, fontSize: 14, textAlign: 'center' }}>{this.state.err}</Text>
        <Pressable onPress={() => this.setState({ err: null })} style={{ paddingHorizontal: 20, paddingVertical: 12, borderRadius: 999, backgroundColor: C.violet }}>
          <Text style={{ color: '#fff', fontFamily: F.semibold, fontSize: 15 }}>Reload screen</Text>
        </Pressable>
      </View>
    );
  }
}

function Shell() {
  const inset = useSafeAreaInsets();
  const lay = useLayout(); // reflows live when a folding phone opens or closes
  const [fontsLoaded] = useFonts({ Sora_300Light, Sora_600SemiBold, Sora_700Bold, Inter_400Regular, Inter_500Medium, Inter_600SemiBold });
  const [ready, setReady] = useState(false);
  const [themeKey, setThemeKey] = useState('');
  const [tab, setTab] = useState<Tab>('home');
  const [openTraining,setOpenTraining]=useState(false);
  const trainingOpened=React.useCallback(()=>setOpenTraining(false),[]);
  const [homeSection, setHomeSection] = useState<HomeSection>('today');
  const [needsSetup, setNeedsSetup] = useState(false);
  const [tour, setTour] = useState(false);
  useEffect(() => onTour(() => setTour(true)), []);
  // Theme changes: recolor and remount the screens (only when the theme itself changed).
  useEffect(() => onSettings((st) => { const k = `${st.palette ?? ''}${st.customColor ?? ''}`; setThemeKey((old) => { if (old === k) return old; applyPalette((st.palette === 'custom' && customPalette(st.customColor ?? '')) || paletteFor(st.palette)); return k; }); }), []);
  useEffect(() => onBriefingTap(() => { setTab('assist' as any); setCoverFull(false); }), []);
  // Folding phones: remember this phone folds once it has been seen open, and go back to the cover
  // screen's own "glance" each time it's closed.
  const [coverFull, setCoverFull] = useState(false);
  useEffect(()=>{if(!ready||needsSetup)return;const t=setTimeout(()=>{void askForNotificationsOnce();},2500);return()=>clearTimeout(t);},[ready,needsSetup]);
  useEffect(()=>{if(!ready)return;return startPageWatchScheduler();},[ready]);
  useEffect(() => {
    if (!ready) return;
    return startWatchReviews(() => {
      setHomeSection('tools');
      setTab('home');
      setCoverFull(true);
    });
  }, [ready]);
  useEffect(() => {
    if (!ready) return;
    if ((lay.wide || knownFoldable()) && !getSettings().foldable) updateSettings({ foldable: true });
    if (lay.wide) setCoverFull(false);
  }, [lay.wide, ready]);

  useEffect(() => {
    (async () => {
      await Promise.all([loadSettings(), memory.load(), loadModes()]);
      setHealthUrl(healthUrl()); checkNet(); void checkUpdated().catch(()=>{}); startAutoUpdates();
      { const st = getSettings(); applyPalette((st.palette === 'custom' && customPalette(st.customColor ?? '')) || paletteFor(st.palette)); setThemeKey(`${st.palette ?? ''}${st.customColor ?? ''}`); }
      setNeedsSetup(!getSettings().glassesModel);
      if (getSettings().glassesModel && !getSettings().toured) setTour(true); // existing users see the tour once
      setReady(true);
      startWeeklyBackup();
      startSync(); // memory and PC hand-offs, both ways
      startHeadsUps(); // leave-by and evening-before notifications
      // A meeting that was recording when Alice closed: offer once to continue it.
      setTimeout(() => { void import('./src/meetingNotes').then(({ offerResumeAfterCrash }) => offerResumeAfterCrash((title, msg) => new Promise((ok) => Alert.alert(title, msg, [{ text: 'Not now', style: 'cancel', onPress: () => ok(false) }, { text: 'Keep recording', onPress: () => ok(true) }])))).catch(() => {}); }, 2500);
      startShiftWidget();
      if (getSettings().glassesModel) {
        startGlasses(); // connects G2's data link; other glasses are plain iPhone Bluetooth audio
        if (!glassesInfoActive().caps.dataLink) maybeHeadsUp(2000);
      }
    })();
    // Hands-free starts: alice://talk (Siri shortcut, Action Button) and the glasses' button.
    const talk = (announceReady = false) => { setTab('assist'); setCoverFull(false); requestListen(announceReady); };
    const offWake = onWake(talk);
    const offSetup = onSettings((st) => { if (!st.glassesModel) setNeedsSetup(true); });
    wakeWordReady();
    const link = (u?: string | null) => {
      if (u === ALICE_TRAINING_LINK || u === ALICE_TRAINING_LINK + '/') {
        setCoverFull(true);
        setOpenTraining(true);
        setTab('settings');
        return;
      }
      if (isTalkLink(u)) return talk();
      const l = parseAliceLink(u);
      if (u && /^alice:\/\/roster\b/i.test(u)) { openShiftRoster(); return; }
      if (u && /^alice:\/\/assist\b/i.test(u)) { setTab('assist'); setCoverFull(false); return; }
      if (u && /^alice:\/\/stop-pc\b/i.test(u)) {
        void import('./src/ai').then(({ desktopRemoteCommand }) => desktopRemoteCommand('emergency_stop')).catch(() => {});
        void import('./src/liveActivity').then(({ endAllLiveActivities }) => endAllLiveActivities()).catch(() => {});
        setTab('assist');
        return;
      }
      if (l?.kind === 'recap') speakRecap();
      else if (l?.kind === 'read') readThis({ url: l.url, text: l.text }).then((msg) => { if (!/^Okay, reading/.test(msg)) speak(msg); }).catch(() => {});
    };
    Linking.getInitialURL().then(link);
    const sub = Linking.addEventListener('url', ({ url }) => link(url));
    recapReady();
    morningBriefingReady();
    // Ask for Calendar and Reminders up front while you're looking at the screen; a permission pop-up that
    // appears later, mid-conversation with the phone in your pocket, would block "add it to my calendar".
    (async () => {
      try {
        if ((await Calendar.getCalendarPermissions()).status === 'undetermined') await Calendar.requestCalendarPermissions();
        if ((await Calendar.getRemindersPermissions()).status === 'undetermined') await Calendar.requestRemindersPermissions();
      } catch {}
    })();
    const offBtn = onGlassesButton(talk);
    return () => { sub.remove(); offBtn(); offWake(); offSetup(); };
  }, []);

  const openTab = (next: Tab) => {
    if (lay.cover && next === 'assist') setCoverFull(false);
    setTab(next);
  };
  const screens: Record<Tab, React.ReactNode> = {
    home: <Home go={openTab} section={homeSection} onSection={setHomeSection} talkBeside={lay.split} compact={lay.split && lay.compact} />,
    assist: <Assist />, media: <Media />, memory: <Memory />, settings: <Settings openTraining={openTraining} onTrainingOpened={trainingOpened} />,
  };
  return (
    <ThemeContext.Provider value={themeKey}>
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar style="light" />
      <Backdrop />
      <View style={{ flex: 1, paddingTop: inset.top }}>
        <ScreenErrorBoundary>
        {ready && fontsLoaded && needsSetup ? <Centered wide={lay.wide}><Onboarding onDone={() => { setNeedsSetup(false); startGlasses(); if (!getSettings().toured) setTour(true); }} /></Centered>
          : ready && fontsLoaded && tour ? <Centered wide={lay.wide}><Tour onDone={() => { setTour(false); setTab('assist' as any); }} /></Centered>
          : ready && fontsLoaded && lay.wide ? (
            // Unfolded: rail on the left, the screen you picked, and (when there's room) Alice ready to talk on the right.
            <View style={{ flex: 1, flexDirection: 'row', paddingLeft: lay.inset.left, paddingRight: lay.inset.right }}>
              <Rail tab={lay.split && tab === 'assist' ? 'home' : tab} setTab={setTab} showTalk={!lay.split} width={lay.railWidth} />
              {lay.split ? <>
                <View style={{ width: lay.left }}><FadeIn k={tab}>{screens[tab === 'assist' ? 'home' : tab]}</FadeIn></View>
                <View style={{ width: 1, marginVertical: 24, backgroundColor: 'rgba(255,255,255,0.08)' }} />
                <View style={{ width: lay.right }}><Assist orbSize={200} paneWidth={lay.right} /></View>
              </> : <View style={{ flex: 1 }}>{tab === 'assist' ? <Assist orbSize={230} /> : screens[tab]}</View>}
            </View>
          )
          : ready && fontsLoaded && lay.cover && !coverFull ? <Assist variant="cover" onOpenApp={() => { setCoverFull(true); setTab('home'); }} />
          : ready && fontsLoaded ? <FadeIn k={tab}>{screens[tab]}</FadeIn> : <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><Orb size={140} /></View>}
        </ScreenErrorBoundary>
      </View>
      {ready && fontsLoaded && !needsSetup && !tour && !(lay.cover && !coverFull) ? <ActivityBanner /> : null}
      {ready && fontsLoaded && !needsSetup ? <><ShiftRosterModal /><LibraryModal /><MeetingModeModal /><ActivityModal /></> : null}
      {ready && fontsLoaded && !needsSetup && !tour && !lay.wide && !(lay.cover && !coverFull)
        ? <TabBar tab={tab} setTab={openTab} /> : null}
    </View>
    </ThemeContext.Provider>
  );
}

/** Each screen eases in (a short fade and lift) when you switch to it. */
function FadeIn({ k, children }: { k: string; children: React.ReactNode }) {
  const a = React.useRef(new Animated.Value(1)).current;
  const first = React.useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    a.setValue(0); Animated.timing(a, { toValue: 1, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [k]);
  return <Animated.View style={{ flex: 1, opacity: a, transform: [{ translateY: a.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }}>{children}</Animated.View>;
}

/** Setup and tour read best at phone width, so on an unfolded screen they sit in a centered column. */
function Centered({ wide, children }: { wide: boolean; children: React.ReactNode }) {
  if (!wide) return <>{children}</>;
  return <View style={{ flex: 1, alignItems: 'center' }}><View style={{ flex: 1, width: '100%', maxWidth: 560 }}>{children}</View></View>;
}

export default function App() {
  return <SafeAreaProvider><Shell /><ActionReview /></SafeAreaProvider>;
}
