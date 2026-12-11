import { micExplainsBusy } from '../micState';
import React from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { requestListen, requestAsk } from '../triggers';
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

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Late night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function Home({ go }: { go: (t: Tab) => void }) {
  const g = useGlasses();
  const s = useSettings();
  const m = useMemory();
  const info = activeGlasses();
  const own = info.caps.dataLink; // G2: Alice's own data link; others: plain iPhone Bluetooth audio
  const [btName, setBtName] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (own) return;
    const check = () => bluetoothAudioName().then(setBtName);
    check(); const t = setInterval(check, 5000); return () => clearInterval(t);
  }, [own]);
  const [label, color] = own ? (LINK[g.link] ?? ['Unknown', C.sub])
    : info.id === 'none' ? ['Phone only', C.sub]
    : btName ? [`${btName} connected`, C.mint] : ['Glasses not connected', C.sub];
  const {width,height}=useWindowDimensions();
  const orbSize=Math.min(190,Math.max(120,Math.round(Math.min(width,height)*0.40)));
  const talk=()=>{go('assist');requestListen();};
  const ask=(text:string)=>{go('assist');requestAsk(text);};
  const quickActions:{title:string;detail:string;icon:keyof typeof Ionicons.glyphMap;color:string;run:()=>void}[]=[
    {title:'Daily briefing',detail:'See what needs attention',icon:'calendar-outline',color:C.cyan,run:()=>ask('Give me my daily briefing.')},
    {title:'Make a plan',detail:'Organize your next steps',icon:'list-outline',color:C.violet,run:()=>ask('Help me make a plan.')},
    {title:'Memory',detail:'Review saved information',icon:'bookmark-outline',color:C.mint,run:()=>go('memory')},
    {title:'Media',detail:'Photos and videos',icon:'images-outline',color:C.pink,run:()=>go('media')},
  ];
  const connected = g.link === 'connected';
  const busySec = g.busy && g.busySince ? Math.round((Date.now() - g.busySince) / 1000) : 0;

  return (
    <ScrollView style={S.screen} contentContainerStyle={S.pad}>
      <View style={{gap:10}}>
        <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12}}>
          <View style={{flex:1,gap:4}}>
            <Text style={{color:C.cyan,fontFamily:F.semibold,fontSize:11,letterSpacing:2}}>ALICE / PERSONAL ASSISTANT</Text>
            <Text accessibilityRole="header" style={S.h1}>{greeting()}.</Text>
            <Text style={S.dim}>{new Date().toLocaleDateString(undefined,{weekday:'long',month:'long',day:'numeric'})}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Open settings" onPress={()=>go('settings')} style={({pressed})=>({width:48,height:48,borderRadius:24,alignItems:'center',justifyContent:'center',backgroundColor:C.glass,borderWidth:1,borderColor:C.glassBorder,opacity:pressed?0.7:1})}>
            <Ionicons name="options-outline" size={23} color={C.ink}/>
          </Pressable>
        </View>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
          <Pill dot text={label} color={color}/>
          {own && g.heartbeat !== undefined ? <Pill dot text={`${g.heartbeat}%`} color={g.heartbeat <= s.lowBatteryAlert ? C.red : C.mint}/> : null}
          {s.privacyMode?<Pill dot text="Privacy on" color={C.amber}/>:null}
        </View>
      </View>

      <Glass radius={30} style={{padding:18,gap:12,borderColor:'rgba(140,107,255,0.38)',backgroundColor:'rgba(30,22,64,0.30)'}}>
        <View style={{alignItems:'center'}}>
          <Pressable accessibilityRole="button" accessibilityLabel="Start talking to Alice" onPress={talk} style={({pressed})=>({opacity:pressed?0.8:1})}>
            <Orb size={orbSize} state={s.privacyMode?'idle':g.busy?'listening':'idle'}/>
          </Pressable>
          <Text style={{fontFamily:F.display,fontSize:23,color:C.ink,textAlign:'center'}}>Your day. Your assistant.</Text>
          <Text style={[S.dim,{textAlign:'center',marginTop:4}]}>{s.privacyMode?'Privacy mode is on. Local commands are available.':'Ask a question, make a plan, or just start talking.'}</Text>
        </View>
        <Btn title="Talk to Alice" icon="mic" onPress={talk}/>
        <Btn title="Type a message" icon="chatbubble-outline" kind="ghost" onPress={()=>go('assist')}/>
      </Glass>

      <View style={{gap:10}}>
        <Text accessibilityRole="header" style={S.h2}>Quick actions</Text>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:10}}>
          {quickActions.map(a=><Pressable key={a.title} accessibilityRole="button" accessibilityLabel={a.title} onPress={()=>{tick('select');a.run();}} style={({pressed})=>({flexBasis:'46%',flexGrow:1,minHeight:90,borderRadius:20,opacity:pressed?0.72:1})}>
            <Glass radius={20} style={{flex:1,padding:13,gap:8}}>
              <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center'}}>
                <Ionicons name={a.icon} color={a.color} size={23}/>
                <Ionicons name="chevron-forward" color={C.sub} size={15}/>
              </View>
              <Text style={{fontFamily:F.semibold,fontSize:14,color:C.ink}}>{a.title}</Text>
              <Text style={{fontFamily:F.regular,fontSize:12,color:C.sub}}>{a.detail}</Text>
            </Glass>
          </Pressable>)}
        </View>
      </View>

      <Text accessibilityRole="header" style={S.h2}>Your day at a glance</Text>
      <TodayCard go={go}/>
      <CommandCenterCard/>
      <AssignmentCard/>
      <Text accessibilityRole="header" style={S.h2}>Intelligence & monitoring</Text>
      <WatchtowerCard/>
      <PageWatchCard/>
      <CouncilCard/>

      {own && g.busy && !g.aiListening && !micExplainsBusy() && busySec >= 15 ? (
        <Card tone="alert">
          <View style={S.row}><Ionicons name="radio-button-on" size={18} color={C.red} /><Text style={[S.h2, { color: C.red }]}>Glasses camera may be recording{busySec ? ` · ${busySec} s` : ''}</Text></View>
          <Text style={S.dim}>Don't plug the glasses into USB until it stops. Plugging in mid-recording is what overwrote a photo before.</Text>
        </Card>
      ) : null}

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
          <Text style={S.dim}>{info.id === 'none' ? 'Alice uses the iPhone speaker, microphone and camera.' : btName ? `Alice talks through ${btName}. Say "Hey Alice" or tap the orb.` : 'Put the glasses on and connect them in iPhone Settings > Bluetooth. Alice uses them automatically.'}</Text>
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
    </ScrollView>
  );
}
