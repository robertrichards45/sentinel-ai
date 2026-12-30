import {responseStyles,responseLengths} from '../responseStyleCore';
import { wakeWordHealth } from '../wakeWord';
import React, { useEffect, useState, useRef } from 'react';
import { Alert, BackHandler, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { useSettings } from '../hooks';
import { updateSettings, settingsRecovery } from '../settings';
import { serverStatus, DEFAULT_SERVER } from '../ai';
import {serverOrigin} from '../serverScopeCore';
import { addModePack } from '../modeStore';
import { glasses, WRITES_ENABLED } from '../ble';
import { FEATURES, STATUS_LABEL, Status } from '../features';
import { diaryEvents } from '../diary';
import { previewLiveVoice } from '../live';
import { glassesInfo } from '../glasses/catalog';
import {takingNotes} from '../meetingNotes';
import {QuietHoursCard} from './QuietHoursCard';
import {setEveningRecap,speakRecap} from '../recap';
import { setMorningBriefing } from '../morningBriefing';
import {quietAtMinute} from '../quietHoursCore';
import { Btn, C, Card, F, Field, Glass, Ionicons, Pill, S, Surface, Toggle, Title, tick } from '../ui';
import { VOICES, VOICE_STYLES, speak } from '../voice';
import { allModes } from '../modeStore';
import { connSecret, homeControl } from '../connections';
import {normalizeHook,secureConnectionUrl} from '../connectionCore';
import { connectGmail, disconnectGmail, gmailConnected, gmailConfigured } from '../gmail';
import { showTour } from '../triggers';
import { Repwright } from './Repwright';
import {CompanionPortals} from './CompanionPortals';
import {UsageCard} from './UsageCard';
import {IntegrationCard} from './IntegrationCard';
import {TransferCard} from './TransferCard';
import {DesktopCard} from './DesktopCard';
import {NotificationsCard} from './NotificationsCard';
import {checkReleaseStatus,installedBuildText,whatsNewText} from '../whatsNew';
import {checkCodeUpdate,codeUpdateReady,otaStatusText,restartIntoUpdate} from '../otaUpdates';
import {isolated} from '../contextScopeCore';
import { clockTime, clockDateTime, clockParts } from '../timeFormat';

const STATUS_COLOR: Record<Status, string> = { tested: C.mint, built: C.violet, partial: C.amber, blocked: C.red, unsupported: C.sub, proposed: C.sub };

const SETTINGS_GROUPS=[
 {id:'voice',title:'Voice & conversation',detail:'Voice, wake word, language and listening',keywords:'voice wake hey alice mic tone style speed pitch translate speech',icon:'mic-outline',color:C.violet},
 {id:'devices',title:'Devices & connections',detail:'Glasses, connected services and companion apps',keywords:'glasses bluetooth ble gmail home assistant webhook shortcut repwright training desktop pc',icon:'glasses-outline',color:C.cyan},
 {id:'personal',title:'Personal assistant',detail:'Daily reviews, vocabulary and shortcuts',keywords:'briefing recap quiet hours calendar clock theme color palette vocabulary pronunciation names',icon:'sparkles-outline',color:C.pink},
 {id:'privacy',title:'Privacy & safety',detail:'Conversation context, approvals and emergency help',keywords:'privacy isolated confirm approval emergency 911 backup restore',icon:'shield-checkmark-outline',color:C.mint},
 {id:'system',title:'AI & app management',detail:'Updates, usage, server and diagnostics',keywords:'update ota usage budget spend cost server provider diagnostics logs diary features',icon:'settings-outline',color:C.amber},
] as const;
type SettingsGroup=typeof SETTINGS_GROUPS[number]['id'];

export default function Settings({openTraining=false,onTrainingOpened}:{openTraining?:boolean;onTrainingOpened?:()=>void}={}) {
  const s = useSettings();
  const [group,setGroup]=useState<SettingsGroup|null>(null);
  const [settingsSearch, setSettingsSearch] = useState('');
  const matchingGroups = settingsSearch.trim()
    ? SETTINGS_GROUPS.filter((g) => `${g.title} ${g.detail} ${g.keywords}`.toLowerCase().includes(settingsSearch.trim().toLowerCase()))
    : SETTINGS_GROUPS;
  const scroll=useRef<React.ComponentRef<typeof ScrollView>>(null);
  const openGroup=(id:SettingsGroup|null)=>{tick('select');setGroup(id);scroll.current?.scrollTo({y:0,animated:false});};
  useEffect(()=>{if(openTraining){setGroup('devices');scroll.current?.scrollTo({y:0,animated:false});onTrainingOpened?.();}},[openTraining,onTrainingOpened]);
  useEffect(()=>{if(!group)return;const back=BackHandler.addEventListener('hardwareBackPress',()=>{setGroup(null);scroll.current?.scrollTo({y:0,animated:false});return true;});return()=>back.remove();},[group]);
  const gInfo = glassesInfo(s.glassesModel || 'g2');
  const [srv, setSrv] = useState<{ ok: boolean; detail: string } | null>(null);
  const [msg, setMsg] = useState('');
  const [pack, setPack] = useState('');
  const [serverMsg,setServerMsg]=useState('');
  const [showMatrix, setShowMatrix] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [perMode, setPerMode] = useState(false);
  const [serverDraft,setServerDraft]=useState(s.serverUrl),[serverSaving,setServerSaving]=useState(false);
  const checkEpoch=useRef(0);
  const check=()=>{const token=++checkEpoch.current;setSrv(null);void serverStatus().then(v=>{if(checkEpoch.current===token)setSrv(v);});};
  useEffect(()=>{setServerDraft(s.serverUrl);check();return()=>{checkEpoch.current++;};},[s.serverUrl,s.privacyMode]);
  const saveServer=()=>{const origin=serverOrigin(serverDraft);if(!origin){setServerMsg('Enter an HTTPS origin only, without a path, credentials or query.');return;}if(serverSaving)return;Alert.alert('Change Alice’s AI server?', 'New AI requests and personal context will go to '+origin+'. Only use a gateway you own and trust. Current conversations will stop.',[{text:'Cancel',style:'cancel'},{text:'Use server',onPress:()=>{setServerSaving(true);void updateSettings({serverUrl:serverDraft.trim()?origin:''}).then(()=>setServerMsg('Server address saved.')).catch(()=>setServerMsg('Server changed for this session, but saving failed. Check the setting after restarting.')).finally(()=>setServerSaving(false));}}]);};
  const [, bump] = useState(0);
  useEffect(() => { const off = glasses.on((e: any) => { if (e.kind === 'command' || e.kind === 'link') bump((x) => x + 1); }); return () => { off(); }; }, []);

  const exportLog = async () => {
    const f = new File(Paths.cache, `alice-ble-${Date.now()}.jsonl`);
    f.create();
    await f.write(glasses.log.map((l) => JSON.stringify(l)).join('\n'));
    await Sharing.shareAsync(f.uri, { mimeType: 'text/plain', dialogTitle: 'Share Bluetooth log' });
  };

  // Preview with the voice you will actually hear: the live conversation voice when Live conversation is on.
  const preview = (text = "Hi, I'm Alice. This is how I sound.") => (s.liveConversation ? previewLiveVoice(text).catch(() => speak(text)) : speak(text));

  const exportDiary = async () => {
    const f = new File(Paths.cache, `alice-diary-${Date.now()}.jsonl`);
    f.create();
    await f.write(diaryEvents().map((l) => JSON.stringify(l)).join('\n'));
    await Sharing.shareAsync(f.uri, { mimeType: 'text/plain', dialogTitle: 'Share diagnostic diary' });
  };

  return (
    <ScrollView ref={scroll} style={S.screen} contentContainerStyle={S.pad} keyboardShouldPersistTaps="handled">
      <View style={{gap:4}}>
        <Text style={{fontFamily:F.semibold,fontSize:11,letterSpacing:2,color:C.cyan}}>ALICE / PREFERENCES</Text>
        <Title sub={group?SETTINGS_GROUPS.find(g=>g.id===group)?.detail:'Make Alice work the way you want.'}>{group?SETTINGS_GROUPS.find(g=>g.id===group)?.title:'Settings'}</Title>
      </View>
      {settingsRecovery()?<Text accessibilityLiveRegion="polite" style={{color:C.amber}}>{settingsRecovery()==='backup'?'Your saved settings could not be read at startup, so Alice restored the last good copy. Check that everything looks right.':'Your saved settings could not be read at startup and no good copy was found, so Alice started with default settings. The unreadable copy was kept aside.'}</Text>:null}
      {!group?<><Glass radius={24} style={{padding:16,gap:10}}>
        <Text style={S.h2}>Your assistant at a glance</Text>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
          <Pill dot text={s.privacyMode?'Privacy on':'Privacy off'} color={s.privacyMode?C.amber:C.sub}/>
          <Pill dot text={s.heyAlice?'Wake word enabled':'Wake word off'} color={s.heyAlice?C.mint:C.sub}/>
          <Pill dot text={srv?(srv.ok?'Server reachable':'Server unavailable'):'Checking server'} color={srv?(srv.ok?C.mint:C.red):C.amber}/>
        </View>
        <Text style={[S.dim, S.tabular]}>{installedBuildText()}</Text>
      </Glass>
      <Surface radius={16} style={{flexDirection:'row',alignItems:'center',paddingHorizontal:12,gap:8}}>
        <Ionicons name="search-outline" size={18} color={C.sub}/>
        <TextInput
          value={settingsSearch}
          onChangeText={setSettingsSearch}
          placeholder="Search settings (voice, glasses, updates, privacy…)"
          placeholderTextColor={C.faint}
          style={{flex:1,minHeight:44,color:C.ink,fontFamily:F.regular,fontSize:15}}
          accessibilityLabel="Search settings"
          keyboardAppearance="dark"
        />
        {settingsSearch ? <Pressable onPress={() => setSettingsSearch('')} accessibilityLabel="Clear search"><Ionicons name="close-circle" size={18} color={C.sub}/></Pressable> : null}
      </Surface>
      <Surface radius={22} style={{overflow:'hidden'}}>
        {matchingGroups.length ? matchingGroups.map((g, idx)=><View key={g.id}>
          {idx > 0 ? <View style={[S.divider, { marginLeft: 70 }]} /> : null}
          <Pressable accessibilityRole="button" accessibilityLabel={g.title} accessibilityHint={g.detail} onPress={()=>openGroup(g.id)} style={({pressed})=>({opacity:pressed?0.72:1,padding:14,flexDirection:'row',alignItems:'center',gap:12,minHeight:72})}>
            <View style={{width:42,height:42,borderRadius:13,backgroundColor:'rgba(255,255,255,0.06)',borderWidth:1,borderColor:'rgba(255,255,255,0.10)',alignItems:'center',justifyContent:'center'}}><Ionicons name={g.icon} size={22} color={g.color}/></View>
            <View style={{flex:1,gap:2}}><Text style={S.h2}>{g.title}</Text><Text style={S.dim}>{g.detail}</Text></View>
            <Ionicons name="chevron-forward" size={18} color={C.sub}/>
          </Pressable>
        </View>) : <Text style={[S.dim, { padding: 16 }]}>No settings categories match "{settingsSearch}".</Text>}
      </Surface>
      <NotificationsCard/>
      <DesktopCard/>
      <TransferCard/>
      <Btn kind="ghost" icon="sparkles-outline" title="Explore what Alice can do" onPress={showTour}/>
      </>:<Btn kind="ghost" icon="arrow-back" title="All settings" onPress={()=>openGroup(null)}/>}
      {group==='voice'?<>
      <Card title="Alice's voice">
        <Text style={S.dim}>Natural voices need internet. Without it, Alice uses the iPhone voice automatically.</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {VOICES.map((v) => {
            const on = s.voice === v.id;
            const inner = (
              <View style={{ paddingVertical: 8, paddingHorizontal: 13 }}>
                <Text style={{ color: on ? '#FFFFFF' : C.ink, fontFamily: on ? F.semibold : F.medium, fontSize: 14 }}>{v.label}</Text>
                <Text style={{ color: on ? 'rgba(255,255,255,0.85)' : C.sub, fontFamily: F.regular, fontSize: 12 }}>{v.feel}</Text>
              </View>
            );
            return (
              <Pressable key={v.id} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${v.label}, ${v.feel}`}
                onPress={async () => { await updateSettings({ voice: v.id }); preview(); }}>
                {on
                  ? <View style={{ borderRadius: 16, backgroundColor: C.violet, shadowColor: C.violet, shadowOpacity: 0.8, shadowRadius: 10, shadowOffset: { width: 0, height: 0 } }}>{inner}</View>
                  : <Glass radius={16}>{inner}</Glass>}
              </Pressable>
            );
          })}
        </View>
        <Text style={[S.dim, { fontFamily: F.medium, marginTop: 4 }]}>Style and accent</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {VOICE_STYLES.map((v) => (
            <Chip key={v.id} on={s.voiceStyle === v.id} label={v.label} onPress={async () => { await updateSettings({ voiceStyle: v.id }); preview(); }} />
          ))}
        </View>
        <View style={S.row}>
          <Text style={[S.body, { flex: 1 }]}>Pitch {s.voicePitch === 0 ? 'normal' : s.voicePitch < 0 ? `deeper ${-s.voicePitch}` : `higher ${s.voicePitch}`}</Text>
          <Btn kind="ghost" title="−" onPress={() => updateSettings({ voicePitch: Math.max(-2, s.voicePitch - 1) })} />
          <Btn kind="ghost" title="+" onPress={() => updateSettings({ voicePitch: Math.min(2, s.voicePitch + 1) })} />
        </View>
        <Text style={S.dim}>Previews play in the same voice you hear in conversation. Pitch only applies when Live conversation is off.</Text>
        <View style={S.row}>
          <Btn style={{ flex: 1 }} kind="ghost" icon="volume-high-outline" title="Hear it" onPress={() => preview()} />
          <Btn style={{ flex: 1 }} kind="ghost" title={perMode ? 'Done' : 'Voice per mode'} onPress={() => setPerMode(!perMode)} />
        </View>
        {perMode ? allModes().map((m) => (
          <View key={m.id} style={{ gap: 6, borderTopWidth: 1, borderColor: C.line, paddingTop: 8 }}>
            <Text style={S.body}>{m.name}: {s.modeVoices[m.id] ? VOICES.find((v) => v.id === s.modeVoices[m.id])?.label : 'main voice'}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              <Chip on={!s.modeVoices[m.id]} label="Main" onPress={() => { const mv = { ...s.modeVoices }; delete mv[m.id]; updateSettings({ modeVoices: mv }); }} />
              {VOICES.map((v) => (
                <Chip key={v.id} on={s.modeVoices[m.id] === v.id} label={v.label}
                  onPress={async () => { await updateSettings({ modeVoices: { ...s.modeVoices, [m.id]: v.id } }); speak(`This is ${m.name} mode.`, undefined, m.id); }} />
              ))}
            </ScrollView>
          </View>
        )) : null}
      </Card>

      <Card title="Conversation personality">
        <Text style={S.dim}>Change how Alice responds, separately from her speaking voice. Say “be more serious” or “let’s be playful” during conversation.</Text>
        <Text style={S.h2}>Tone</Text>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{responseStyles.map(v=><Chip key={v} label={v.charAt(0).toUpperCase()+v.slice(1)} on={s.responseStyle===v} onPress={()=>updateSettings({responseStyle:v})}/>)}</View>
        <Text style={S.h2}>Answer length</Text>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{responseLengths.map(v=><Chip key={v} label={v.charAt(0).toUpperCase()+v.slice(1)} on={s.responseLength===v} onPress={()=>updateSettings({responseLength:v})}/>)}</View>
      </Card>
      <Card title="Conversation">
        <Toggle label="Live conversation" hint="Talk back and forth like a phone call, and interrupt Alice any time. Turn off to ask one question at a time." value={s.liveConversation} onChange={(v) => updateSettings({ liveConversation: v })} />
      </Card>

      <Card title="Voice">
        <Toggle label="Daily heads-up" hint="The first time your glasses connect each day, Alice tells you what's on your calendar today." value={s.dailyHeadsUp} onChange={(v) => updateSettings({ dailyHeadsUp: v })} />
        <Toggle label={'"Hey Alice"'} hint={'Say "Hey Alice" to start talking, no Siri. Uses the phone\'s microphone and Apple\'s on-device recognition (nothing is sent until she wakes). Works while Alice is open or in the background, not after you swipe her closed.'} value={s.heyAlice} onChange={(v) => updateSettings({ heyAlice: v })} />
        <BackgroundStatus on={s.heyAlice} />
        {gInfo.caps.dataLink ? <>
        <Toggle label="Conversation through the glasses" hint="Press the glasses button and just talk. Alice hears when you stop, answers, then listens for a follow-up, like the Wheat app." value={s.glassesConversation} onChange={(v) => updateSettings({ glassesConversation: v })} />
        <Toggle label="Hear Alice in the glasses" hint="Connects the glasses to your iPhone as Bluetooth headphones (the same way the Wheat app does), so Alice's voice, and music, play through them." value={s.glassesAudio} onChange={(v) => updateSettings({ glassesAudio: v })} />
        {s.glassesAudio ? <View style={[S.row, { justifyContent: 'space-between' }]}><Text style={[S.dim, { flex: 1 }]}>{glasses.lastCommand ? (glasses.lastCommand.error ? `Couldn't reach the glasses: ${glasses.lastCommand.error}` : `Headphones request sent ${clockTime(new Date(glasses.lastCommand.at))}`) : 'Waiting for the glasses to connect'}</Text><Btn kind="ghost" title="Send again" onPress={() => glasses.syncAudio(true)} /></View> : null}
        </> : null}
        <Toggle label="Use glasses microphone" hint="When the glasses are connected as headphones" value={s.preferGlassesMic} onChange={(v) => updateSettings({ preferGlassesMic: v })} />
        <Field label="Translate into" value={s.translateTo} onChange={(v) => updateSettings({ translateTo: v })} />
        <Field label="Voice language (e.g. en-US)" value={s.voiceLanguage} onChange={(v) => updateSettings({ voiceLanguage: v })} />
        <View style={S.row}>
          <Text style={[S.body, { flex: 1 }]}>Speech speed {s.speechRate.toFixed(1)}×</Text>
          <Btn kind="ghost" title="−" onPress={() => updateSettings({ speechRate: Math.max(0.5, +(s.speechRate - 0.1).toFixed(1)) })} />
          <Btn kind="ghost" title="+" onPress={() => updateSettings({ speechRate: Math.min(1.6, +(s.speechRate + 0.1).toFixed(1)) })} />
        </View>
      </Card>

      <Card title="Listening">
        <Toggle label="Ignore background noise" hint="Alice learns your room's normal noise (TV, fan, people nearby) and only listens when someone is clearly talking to her. Turn off if she misses you when you speak quietly." value={s.noiseFilter} onChange={(v) => updateSettings({ noiseFilter: v })} />
      </Card>

      </>:null}
      {group==='devices'?<>
      <Card title="Your glasses" right={<Btn kind="ghost" title="Change" onPress={() => updateSettings({ glassesModel: '' })} />}>
        <Text style={S.body}>{gInfo.name}</Text>
        <Text style={S.dim}>{gInfo.examples}</Text>
        {gInfo.comingSoon ? <Text style={[S.dim, { color: C.amber }]}>{gInfo.comingSoon}</Text> : null}
      </Card>

      {gInfo.caps.dataLink ? <Card title="Talk through your glasses">
        <Text style={S.dim}>Use your glasses' own AI button or wake word, then just talk. Alice hears you through the glasses' microphone and answers, on any screen and while your phone is locked, as long as Alice is open in the background and the glasses are connected.</Text>
        <Text style={S.dim}>Also works: a Siri shortcut with "Open URLs" alice://talk named "Alice", then "Hey Siri, Alice".</Text>
      </Card> : null}

      <Connections />

      <Repwright />
      <CompanionPortals />

      </>:null}
      {group==='personal'?<>
      <QuietHoursCard />
      <Card title="Catch-ups and recaps">
        <Toggle label="Catch me up" hint="When your glasses reconnect after 2+ hours away, Alice tells you what's left today, your timers and anything coming up." value={s.catchUp} onChange={(v) => updateSettings({ catchUp: v })} />
        <Toggle label="Evening recap" hint="A generic daily review notification. Open Alice to read the local recap when ready." value={s.eveningRecap} onChange={(v) => {void setEveningRecap(v).catch(e=>Alert.alert('Recap notification',String(e?.message??e)));}} />
        <Btn kind="ghost" title="Read daily review aloud" onPress={()=>{void speakRecap();}} />
        {s.eveningRecap&&quietAtMinute(s.quietHours,s.recapHour*60)?<Text style={S.dim}>Recap notification paused: choose a time outside quiet hours.</Text>:null}
        {s.eveningRecap ? (
          <View style={S.row}>
            <Text style={[S.body, { flex: 1 }]}>Recap at {((s.recapHour + 11) % 12) + 1} {s.recapHour < 12 ? 'AM' : 'PM'}</Text>
            <Btn kind="ghost" title="−" onPress={() => updateSettings({ recapHour: (s.recapHour + 23) % 24 })} />
            <Btn kind="ghost" title="+" onPress={() => updateSettings({ recapHour: (s.recapHour + 1) % 24 })} />
          </View>
        ) : null}
      </Card>

      <Card title="Morning briefing">
        <Toggle label="Morning briefing" hint="A notification each morning. Tap it and Alice opens with today’s plans, weather, reminders and headlines. You can also just say “good morning”." value={s.morningBriefing} onChange={(v) => {void setMorningBriefing(v).catch(e=>Alert.alert('Morning briefing',String(e?.message??e)));}} />
        {s.morningBriefing&&quietAtMinute(s.quietHours,s.briefingHour*60+s.briefingMinute)?<Text style={S.dim}>Paused: that time is inside your quiet hours.</Text>:null}
        {s.morningBriefing ? (
          <View style={S.row}>
            <Text style={[S.body, { flex: 1 }]}>At {clockTime(new Date(2000,0,1,s.briefingHour,s.briefingMinute))}</Text>
            <Btn kind="ghost" title="−" onPress={() => { const m=(s.briefingHour*60+s.briefingMinute+1440-15)%1440; updateSettings({ briefingHour: Math.floor(m/60), briefingMinute: m%60 }); }} />
            <Btn kind="ghost" title="+" onPress={() => { const m=(s.briefingHour*60+s.briefingMinute+15)%1440; updateSettings({ briefingHour: Math.floor(m/60), briefingMinute: m%60 }); }} />
          </View>
        ) : null}
      </Card>

      <Card title="Read with Alice">
        <Text style={S.dim}>Copy a link or some text, then say "Alice, read me this" (or "sum this up"). To read straight from the Share button: in the Shortcuts app, make a shortcut that shows in the Share Sheet, receives URLs and text, runs URL Encode on the Shortcut Input, then opens alice://read?url=[URL Encoded Text]. Name it Read with Alice. Ask me and I'll walk you through it.</Text>
      </Card>

      <Card title="Words Alice should know">
        <Text style={S.dim}>Names or words she keeps mishearing (like Kylee). She also knows your contacts' names and the people and places you've told her about. You can say "Alice, learn the name Kylee, K-Y-L-E-E."</Text>
        <NameList items={s.customWords ?? []} onChange={(v) => updateSettings({ customWords: v })} placeholder="e.g. Kylee" />
      </Card>

      <Card title="Siri Shortcuts">
        <Text style={S.dim}>Type the exact names of Shortcuts you want Alice to run (smart-home lights, thermostat, scenes, anything in the Shortcuts app). Then say "Alice, lights off".</Text>
        <NameList items={s.shortcuts ?? []} onChange={(v) => updateSettings({ shortcuts: v })} placeholder="e.g. Lights Off" />
      </Card>

      <Card title="Mode packs">
        <Text style={S.dim}>Paste a JSON mode pack to add new modes without updating the app.</Text>
        <Field label="Mode pack JSON" value={pack} onChange={setPack} placeholder='[{"id":"fishing","name":"Fishing","prompt":"…"}]' />
        <Btn kind="ghost" title="Install pack" disabled={!pack} onPress={async () => { const r = await addModePack(pack); setMsg(`Added ${r.added.length} mode(s). ${r.errors.join(' ')}`); setPack(''); }} />
        {msg ? <Text style={S.dim}>{msg}</Text> : null}
      </Card>

      <Btn icon="sparkles-outline" title="What Alice can do" onPress={showTour} />

      </>:null}
      {group==='privacy'?<>
      <Card title="Privacy mode"><Toggle label="Privacy mode" hint="Use local commands instead of online AI." value={s.privacyMode} onChange={v=>updateSettings({privacyMode:v})}/></Card>
      <Card title="Conversation context">
        <Text style={S.dim}>Isolated conversation sends only your current text or recorded question to AI. It does not use saved facts, contacts, history, attachments or assistant tools, and does not save the exchange to personal memory. Live voice and automatic personal announcements pause. This is not a separate account, encrypted work profile or offline Privacy mode. Other screens still contain your saved data. Do not enter protected workplace records.</Text>
        <Toggle label="Isolated conversation" value={s.conversationScope==='isolated'} onChange={v=>{if(!v){void updateSettings({conversationScope:'personal'});return;}if(takingNotes()){Alert.alert('Meeting recording active','Stop the meeting recording before switching conversation context.');return;}Alert.alert('Start isolated conversation?','Current voice and pending assistant requests stop. The current question still goes to your configured AI server. Existing saved data is preserved.',[{text:'Cancel',style:'cancel'},{text:'Start isolated',onPress:()=>{if(takingNotes()){Alert.alert('Meeting recording active','Stop the recording first.');return;}void updateSettings({conversationScope:'isolated'});}}]);}} />
      </Card>
      <Card title="Emergency help">
        <Text style={S.dim}>Say "Alice, I need help" and she gets a text with your location ready for these people (you tap Send), then offers to call 911. Use names from your Contacts or phone numbers.</Text>
        <NameList items={s.emergencyContacts ?? []} onChange={(v) => updateSettings({ emergencyContacts: v })} placeholder="e.g. Mom or 555-123-4567" />
      </Card>

      <Card title="Behaviour">
        <Text style={S.dim}>AI-proposed calendar, reminder, navigation and memory changes require on-screen approval even during a voice conversation. Direct local commands retain their existing confirmation behavior.</Text>
        <Toggle label="Confirm local calendar and navigation commands when on screen" value={s.confirmActions} onChange={(v) => updateSettings({ confirmActions: v })} />
        <View style={S.row}>
          <Text style={[S.body, { flex: 1 }]}>Low battery alert at {s.lowBatteryAlert}%</Text>
          <Btn kind="ghost" title="−" onPress={() => updateSettings({ lowBatteryAlert: Math.max(5, s.lowBatteryAlert - 5) })} />
          <Btn kind="ghost" title="+" onPress={() => updateSettings({ lowBatteryAlert: Math.min(50, s.lowBatteryAlert + 5) })} />
        </View>
      </Card>

      </>:null}
      {group==='system'?<>
      <UpdateCenter />
      <Card title="Alice's AI" right={<Pill dot text={srv ? (srv.ok ? 'Online' : 'Offline') : 'Checking'} color={srv ? (srv.ok ? C.mint : C.red) : C.amber} />}>
        <Text style={S.dim}>{srv?.detail ?? 'Checking the connection…'}</Text>
        <Text style={S.dim}>No API key needed. Alice signs in to her own server automatically, and keys never live on this iPhone.</Text>
        <View style={S.row}>
          <Btn kind="ghost" icon="refresh" title="Check again" onPress={check} />
          <Btn kind="ghost" title={advanced ? 'Hide advanced' : 'Advanced'} onPress={() => setAdvanced(!advanced)} />
        </View>
        {advanced ? (
          <>
            <Field label="Server address (blank = Alice's server)" value={serverDraft} onChange={setServerDraft} placeholder={DEFAULT_SERVER} />
            <Text style={S.dim}>Current destination: {serverOrigin(s.serverUrl)??'Invalid server address'}</Text>
            <Btn kind="ghost" title="Save server address" disabled={serverSaving} onPress={saveServer} />
            {serverMsg?<Text accessibilityLiveRegion="polite" style={S.dim}>{serverMsg}</Text>:null}
            <Field label="Force AI for testing: gemini, openai or blank" value={s.providerOverride}
              onChange={(v) => { const t = v.trim().toLowerCase(); if (t === '' || t === 'gemini' || t === 'openai') updateSettings({ providerOverride: t as any }); }} />
          </>
        ) : null}
      </Card>

      <UsageCard />
      <IntegrationCard />

      <Card title="Diagnostics">
        <Text style={S.dim}>Commands to glasses: {WRITES_ENABLED ? 'on' : 'off (read-only)'}. Firmware-update service: always blocked. Packets logged: {glasses.log.length}.</Text>
        <Btn kind="ghost" title="Share Bluetooth log" disabled={!glasses.log.length} onPress={exportLog} />
        <Btn kind="ghost" title="Share diagnostic diary" onPress={exportDiary} />
        <Toggle label="Send limited diagnostics" hint="Alice automatically shares sanitized event measurements with her repair services. Privacy mode pauses upload." value={s.diagnosticsUpload} onChange={v=>updateSettings({diagnosticsUpload:v})} />
        <Text style={S.dim}>The local diary may contain raw errors or problem reports, but automatic repair telemetry sends only fixed event categories and numeric or boolean measurements—never conversation text, recordings, raw error messages or secrets.</Text>
      </Card>

      <Card title="Feature status" right={<Btn kind="ghost" title={showMatrix ? 'Hide' : 'Show'} onPress={() => setShowMatrix(!showMatrix)} />}>
        <Text style={S.dim}>{(['tested', 'built', 'partial', 'blocked', 'unsupported', 'proposed'] as Status[]).map((k) => `${STATUS_LABEL[k]}: ${FEATURES.filter((f) => f.status === k).length}`).join(', ')}</Text>
        {showMatrix ? FEATURES.map((f) => (
          <View key={f.id} style={{ gap: 2, borderTopWidth: 1, borderColor: C.line, paddingTop: 8 }}>
            <View style={[S.row, { justifyContent: 'space-between' }]}><Text style={[S.body, { flex: 1 }]}>{f.name}</Text><Pill text={STATUS_LABEL[f.status]} color={STATUS_COLOR[f.status]} /></View>
            <Text style={S.dim}>{f.detail}{f.needs ? `  Needs: ${f.needs}.` : ''}</Text>
          </View>
        )) : null}
      </Card>
      </>:null}
      <Text style={[S.dim, { textAlign: 'center' }]}>{installedBuildText()}. Unofficial; not affiliated with the glasses maker.</Text>
    </ScrollView>
  );
}

function Chip({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  const t = <Text style={{ color: on ? '#FFFFFF' : C.ink, fontFamily: on ? F.semibold : F.regular, fontSize: 14, paddingVertical: 12, paddingHorizontal: 14 }}>{label}</Text>;
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={label}>
      {on ? <View style={{ borderRadius: 999, backgroundColor: C.violet }}>{t}</View> : <Glass radius={999}>{t}</Glass>}
    </Pressable>
  );
}

/** Small add/remove list for names (shortcuts, emergency contacts). */
function NameList({ items, onChange, placeholder }: { items: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [v, setV] = useState('');
  return (
    <View style={{ gap: 8 }}>
      {items.map((it) => (
        <View key={it} style={[S.row, { justifyContent: 'space-between' }]}>
          <Text style={[S.body, { flex: 1 }]}>{it}</Text>
          <Btn kind="ghost" title="✕" onPress={() => onChange(items.filter((x) => x !== it))} />
        </View>
      ))}
      <Field label="Add" value={v} onChange={setV} placeholder={placeholder} />
      <Btn title="Add" disabled={!v.trim() || items.includes(v.trim())} onPress={() => { onChange([...items, v.trim()].slice(0, 30)); setV(''); }} />
    </View>
  );
}

/** Settings, Connections: Home Assistant, IFTTT and custom webhooks. Secrets go to the Keychain. */
function Connections() {
  const s = useSettings();
  const [token, setToken] = useState('');
  const [key, setKey] = useState('');
  const [hasToken, setHasToken] = useState(false);
  const [hasKey, setHasKey] = useState(false);
  const [msg, setMsg] = useState('');
  const [hookName, setHookName] = useState('');
  const [hookUrl, setHookUrl] = useState('');
  const [gmail, setGmail] = useState(false);
  useEffect(() => { gmailConnected().then(setGmail); }, []);
  useEffect(() => { connSecret.get('ha-token').then((t) => setHasToken(!!t)); connSecret.get('ifttt-key').then((k) => setHasKey(!!k)); }, []);
  return (
    <Card title="Connections">
      {gmailConfigured() ? (
        <View style={{ gap: 8 }}>
          <Text style={S.dim}>Gmail: Alice reads, searches, replies and archives by voice. Everything stays between your phone and Google; sending always needs your OK.</Text>
          <Btn title={gmail ? 'Gmail connected — disconnect' : 'Connect Gmail'} kind={gmail ? 'ghost' : 'primary'} onPress={async () => { if (gmail) { await disconnectGmail(); setGmail(false); setMsg('Gmail disconnected.'); } else { const r = await connectGmail(); setMsg(r); setGmail(await gmailConnected()); } }} />
        </View>
      ) : null}
      <Text style={S.dim}>Home Assistant controls almost any smart-home device (lights, plugs, locks, thermostats, garage, TV, many cars). Paste its address (use the remote Nabu Casa address so it works away from home) and a long-lived access token (Home Assistant: your profile, Security, Long-lived access tokens).</Text>
      <Field label="Home Assistant address" value={s.homeAssistantUrl} onChange={(v) => updateSettings({ homeAssistantUrl: v.trim() })} placeholder="https://yourname.ui.nabu.casa" />
      <Field label={hasToken ? 'Access token (saved — paste to replace)' : 'Access token'} value={token} onChange={setToken} placeholder="eyJ…" secure />
      <View style={[S.row, { gap: 8, flexWrap: 'wrap' }]}>
        <Btn title="Save token" disabled={!token.trim()} onPress={async () => { await connSecret.set('ha-token', token); setToken(''); setHasToken(true); setMsg('Token saved in the Keychain.'); }} />
        <Btn kind="ghost" title="Test" disabled={!s.homeAssistantUrl} onPress={async () => setMsg(await homeControl('what time is it'))} />
      </View>
      <Text style={S.dim}>IFTTT: your Webhooks key (ifttt.com/maker_webhooks, Documentation). Then "Alice, trigger start car" fires the applet named start_car.</Text>
      <Field label={hasKey ? 'IFTTT key (saved — paste to replace)' : 'IFTTT Webhooks key'} value={key} onChange={setKey} placeholder="key" secure />
      <Btn kind="ghost" title="Save IFTTT key" disabled={!key.trim()} onPress={async () => { await connSecret.set('ifttt-key', key); setKey(''); setHasKey(true); setMsg('IFTTT key saved in the Keychain.'); }} />
      <Text style={S.dim}>Custom connections (Zapier, Make, HTTPS webhooks): use an exact unique name, like "Morning routine". External actions require on-screen approval and are disabled in Privacy mode.</Text>
      {(s.webhooks ?? []).map((w) => (
        <View key={w.name} style={[S.row, { justifyContent: 'space-between' }]}>
          <Text style={[S.body, { flex: 1 }]}>{w.name}</Text>
          <Btn kind="ghost" title="✕" onPress={() => updateSettings({ webhooks: s.webhooks.filter((x) => x.name !== w.name) })} />
        </View>
      ))}
      <Field label="Name" value={hookName} onChange={setHookName} placeholder="Morning routine" />
      <Field label="Webhook address" value={hookUrl} onChange={setHookUrl} placeholder="https://hooks.zapier.com/…" />
      <Btn kind="ghost" title="Add connection" disabled={!hookName.trim() || !secureConnectionUrl(hookUrl.trim())} onPress={async()=>{if((s.webhooks??[]).some(w=>normalizeHook(w.name)===normalizeHook(hookName))){setMsg('Use a unique connection name.');return;}if((s.webhooks??[]).length>=30){setMsg('Connection limit reached. Remove an old connection first.');return;}await updateSettings({webhooks:[...(s.webhooks??[]),{name:hookName.trim(),url:hookUrl.trim()}]});setHookName('');setHookUrl('');setMsg('Connection saved.');}} />
      {msg ? <Text style={S.dim}>{msg}</Text> : null}
    </Card>
  );
}

/** Live check: will Alice hear "Hey Alice" when you switch to another app right now? */
function BackgroundStatus({ on }: { on: boolean }) {
  const [h, setH] = React.useState(wakeWordHealth());
  React.useEffect(() => { const t = setInterval(() => setH(wakeWordHealth()), 1500); return () => clearInterval(t); }, []);
  const [text, color] = !on ? ['Off: Alice only hears you while she is on screen.', C.sub]
    : h.running || h.busy ? ['Listening now. Alice will hear "Hey Alice" in other apps and with the phone locked (not after you swipe her closed).', C.mint]
    : h.paused ? ['Paused for a minute after repeated errors. It restarts by itself.', C.amber]
    : ['Starting…', C.amber];
  return (
    <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, marginTop: 6, backgroundColor: color }} />
      <Text style={[S.dim, { flex: 1 }]}>{text}</Text>
    </View>
  );
}

/** Manual update checks are available without a paid conversation. */
function UpdateCenter(){
 const s=useSettings();
 const blocked=s.privacyMode||isolated(s);
 const [busy,setBusy]=useState(false);
 const [result,setResult]=useState<string|null>(null);
 const [checked,setChecked]=useState<number|null>(null);
   const [notes,setNotes]=useState(false);
 const [ota,setOta]=useState(()=>otaStatusText());
 const [updateReady,setUpdateReady]=useState(()=>codeUpdateReady());
 const generation=useRef(0);
 useEffect(()=>{generation.current++;setBusy(false);setResult(null);setChecked(null);return()=>{generation.current++;};},[blocked]);
 const check=async()=>{
  if(busy||blocked)return;
  const token=++generation.current;setBusy(true);setResult(null);setChecked(null);
  try{const [text]=await Promise.all([checkReleaseStatus(),checkCodeUpdate()]);if(generation.current===token){setResult(text);setOta(otaStatusText());setUpdateReady(codeUpdateReady());setChecked(Date.now());}}
  catch{if(generation.current===token)setResult('Could not verify the latest release. Try again when connected.');}
  finally{if(generation.current===token)setBusy(false);}
 };
 return <Card title="App updates" right={<Pill text={busy?'Checking':'Installed'} color={busy?C.amber:C.mint}/>}>
  <Text style={S.body}>{installedBuildText()}</Text>
  <Text style={S.dim}>Check the published download separately from development on GitHub. No AI credits are used for this check.</Text>
  {blocked?<Text style={S.dim}>Online checks are paused in Privacy or Isolated mode.</Text>:null}
  {result?<Text style={S.body} accessibilityLiveRegion="polite">{result}</Text>:null}
  {checked?<Text style={S.dim}>Checked {new Date(checked).toLocaleString()}</Text>:null}
  <Text style={S.dim}>{ota}</Text>
  {updateReady?<Btn kind="primary" icon="refresh" title="Restart Alice to finish the update" onPress={()=>{void restartIntoUpdate().catch(()=>Alert.alert('Unable to restart','The update will start the next time you open Alice.'));}}/>:null}
  <Btn kind="ghost" icon="refresh" title={busy?'Checking…':'Check for updates'} disabled={busy||blocked} onPress={check}/>
  <Btn kind="ghost" title="Open official download page" disabled={blocked} onPress={()=>{void Linking.openURL('https://github.com/robertrichards45/sentinel-ai/releases/latest').catch(()=>Alert.alert('Unable to open release page'));}}/>
  <Btn kind="ghost" title={notes?'Hide installed changes':'Show installed changes'} onPress={()=>setNotes(!notes)}/>
  {notes?<Text style={S.dim}>{whatsNewText()}</Text>:null}
 </Card>;
}
