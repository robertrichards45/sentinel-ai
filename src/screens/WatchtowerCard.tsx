import React,{useEffect,useState} from 'react';
import {Alert,Text,TextInput,View} from 'react-native';
import {watchtower} from '../watchtower';
import {assignments} from '../assignments';
import {Assignment} from '../assignmentCore';
import {reviewSchedule} from '../watchSchedule';
import {defaultReview} from '../watchScheduleCore';
import {useSettings} from '../hooks';
import {quietAtMinute} from '../quietHoursCore';
import {WatchStore,WatchKind,emptyWatch,kindLabel,watchKinds} from '../watchCore';
import {Btn,Card,C,F,S} from '../ui';
export function WatchtowerCard(){
  const settings=useSettings();
  const [state,setState]=useState<WatchStore>(emptyWatch),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[err,setErr]=useState(''),[title,setTitle]=useState(''),[kind,setKind]=useState<WatchKind>('due_soon'),[days,setDays]=useState('3'),[expanded,setExpanded]=useState(false);
  const [items,setItems]=useState<Assignment[]>([]),[editing,setEditing]=useState<string|null>(null),[expiry,setExpiry]=useState(''),[scope,setScope]=useState<string|undefined>(undefined),[once,setOnce]=useState(false);
  const [review,setReview]=useState(defaultReview),[scheduled,setScheduled]=useState(false),[reviewReady,setReviewReady]=useState(false),[hour,setHour]=useState('8'),[minute,setMinute]=useState('0');
  useEffect(()=>{let alive=true;const sub=watchtower.on(s=>{if(alive){setState(s);setLoaded(true);}});
    const refresh=()=>{watchtower.check().then(s=>{if(alive){setState(s);setLoaded(true);}}).catch(e=>{if(alive)setErr(String(e?.message??e));});};
    refresh();assignments.list().then(v=>{if(alive)setItems(v);}).catch(()=>{});const changes=assignments.on(v=>{if(alive)setItems(v);});
    reviewSchedule.get().then(r=>{if(alive){setReview(r.settings);setHour(String(r.settings.hour));setMinute(String(r.settings.minute));setScheduled(r.scheduled);setReviewReady(true);}}).catch(e=>{if(alive)setErr(String(e?.message??e));});
    return()=>{alive=false;sub();changes();};
  },[]);
  useEffect(()=>{let alive=true;void reviewSchedule.get().then(r=>{if(alive)setScheduled(r.scheduled);}).catch(()=>{});return()=>{alive=false;};},[settings.quietHours]);
  const act=async(fn:()=>Promise<unknown>)=>{if(busy)return;setBusy(true);setErr('');try{await fn();}catch(e:any){setErr(String(e?.message??e));}finally{setBusy(false);}};
  const alerts=state.alerts.filter(a=>!a.reviewed).sort((a,b)=>b.date.localeCompare(a.date));
  return <Card title="Watchtower · local rules">
    <Text style={S.dim}>Local assignment alerts; checked while Alice is open or on request. The optional daily phone notification prompts a review, not a background condition check.</Text>
    <Text style={S.body}>{loaded?state.rules.filter(r=>r.state==='active').length+' enabled · '+alerts.length+' unreviewed':'Loading…'}</Text>
    {state.capacityReached?<Text style={{color:C.red}}>Alert storage limit reached. Some matches were not recorded; remove an obsolete rule to free space.</Text>:null}
    <Text style={S.dim}>{state.lastCheck?'Last local review: '+state.lastCheck:'No local review recorded.'}</Text>
    <Btn kind="ghost" title="Check now" disabled={!loaded||busy} onPress={()=>{void act(async()=>setState(await watchtower.check()));}}/>
    {alerts.length?<Btn kind="ghost" title="Mark all reviewed" disabled={busy} onPress={()=>Alert.alert('Mark all current alerts reviewed?','This does not complete assignments.',[{text:'Cancel',style:'cancel'},{text:'Review all',onPress:()=>{void act(()=>watchtower.reviewAll());}}])}/>:null}
    {alerts.slice(0,expanded?50:3).map(a=><View key={a.id} style={{gap:4,paddingVertical:6}}>
      <Text style={S.body}>{a.title}</Text><Text style={S.dim}>{a.reason} · observed {a.date}</Text>
      <Btn kind="ghost" title="Mark reviewed" disabled={busy} onPress={()=>{void act(()=>watchtower.review(a.id));}}/>
    </View>)}
    {alerts.length>3?<Btn kind="ghost" title={expanded?'Show fewer alerts':'Show more alerts'} onPress={()=>setExpanded(!expanded)}/>:null}
    {state.rules.map(r=><View key={r.id} style={{gap:4,paddingVertical:8}}>
      <Text style={{fontFamily:F.semibold,color:C.ink}}>{r.title} · {r.state}</Text>
      <Text style={S.dim}>{kindLabel(r.kind)}{r.kind==='due_soon'||r.kind==='waiting'?' · '+r.days+' days':''}{r.cadence==='once'?' · once per assignment':' · daily'}{r.assignmentId?' · '+(items.find(x=>x.id===r.assignmentId)?.title??'Missing assignment'):' · all assignments'}{r.expires?' · expires '+r.expires:''}</Text>
      <View style={{flexDirection:'row',gap:8}}>
        <Btn kind="ghost" title={r.state==='active'?'Pause':'Enable'} disabled={busy} onPress={()=>{if(r.state==='active'){void act(()=>watchtower.stateFromScreen(r.id,'paused'));return;}void act(async()=>{const p=await watchtower.preview(r.id);Alert.alert('Review automation before enabling',p.title+'\nCondition: '+p.condition+'\nScope: '+p.scope+'\nCadence: '+p.cadence+'\nExpires: '+p.expires+'\nNew alerts if checked now: '+p.count+(p.examples.length?'\n'+p.examples.join('\n'):'')+'\nLocal alerts only. No external actions or background checks.',[{text:'Cancel',style:'cancel'},{text:'Enable',onPress:()=>{void act(async()=>{await watchtower.stateFromScreen(r.id,'active',p.fingerprint);await watchtower.check();});}}]);});}}/>
        <Btn kind="ghost" title="Preview" disabled={busy} onPress={()=>{void act(async()=>{const p=await watchtower.preview(r.id);Alert.alert('Automation preview',p.condition+'\n'+p.scope+'\n'+p.cadence+'\nNew alerts if checked now: '+p.count+(p.examples.length?'\n'+p.examples.join('\n'):'')+'\nNo changes made.');});}}/>
        <Btn kind="ghost" title="Edit" disabled={busy} onPress={()=>{setEditing(r.id);setTitle(r.title);setKind(r.kind);setDays(String(r.days));setExpiry(r.expires??'');setScope(r.assignmentId);setOnce(r.cadence==='once');}}/>
        <Btn kind="ghost" title="Remove" disabled={busy} onPress={()=>Alert.alert('Remove rule and its alert history?',r.title,[{text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:()=>{void act(()=>watchtower.removeFromScreen(r.id));}}])}/>
      </View>
    </View>)}
    {err?<Text style={{color:C.red}}>{err}</Text>:null}
    <TextInput value={title} onChangeText={setTitle} placeholder={editing?'Edit automation name':'New automation name'} placeholderTextColor={C.faint} accessibilityLabel="Automation name" maxLength={120} style={{color:C.ink,padding:10,borderWidth:1,borderColor:C.faint,borderRadius:12}}/>
    {watchKinds.map(k=><Btn key={k} kind="ghost" title={(kind===k?'✓ ':'')+kindLabel(k)} onPress={()=>setKind(k)} disabled={busy}/>)}
    {kind==='due_soon'||kind==='waiting'?<TextInput value={days} onChangeText={setDays} keyboardType="number-pad" maxLength={2} accessibilityLabel="Number of days" placeholder="Days (1–30)" placeholderTextColor={C.faint} style={{color:C.ink,padding:10,borderWidth:1,borderColor:C.faint,borderRadius:12}}/>:null}
    <TextInput value={expiry} onChangeText={setExpiry} placeholder="Expiration (optional YYYY-MM-DD)" placeholderTextColor={C.faint} accessibilityLabel="Rule expiration" maxLength={10} style={{color:C.ink,padding:10,borderWidth:1,borderColor:C.faint,borderRadius:12}}/>
    <Btn kind="ghost" title={once?'Alert once per assignment':'Alert daily'} onPress={()=>setOnce(!once)}/>
    <Text style={S.dim}>Scope: {scope?items.find(x=>x.id===scope)?.title??'Missing assignment':'All assignments'}</Text>
    <Btn kind="ghost" title="All assignments" onPress={()=>setScope(undefined)}/>
    {items.filter(x=>x.status!=='done').map(x=><Btn key={x.id} kind="ghost" title={(scope===x.id?'✓ ':'')+x.title} onPress={()=>setScope(x.id)}/>)}
    <Btn title={editing?'Save as draft':'Create draft rule'} disabled={!loaded||busy||!title.trim()} onPress={()=>{void act(async()=>{const input={title,kind,days:kind==='due_soon'||kind==='waiting'?Number(days):3,expires:expiry.trim()||undefined,assignmentId:scope,cadence:once?'once' as const:'daily' as const};if(editing)await watchtower.editFromScreen(editing,input);else await watchtower.draft(input);setEditing(null);setTitle('');setExpiry('');setScope(undefined);setOnce(false);});}}/>
    {editing?<Btn kind="ghost" title="Cancel edit" onPress={()=>{setEditing(null);setTitle('');setExpiry('');setScope(undefined);setOnce(false);}}/>:null}
    <Text style={S.body}>Daily review notification</Text><Text style={S.dim}>{review.enabled?(quietAtMinute(settings.quietHours,review.hour*60+review.minute)?'Paused by quiet hours':scheduled?'Scheduled on device':'Enabled, but not scheduled — check notification permission'):'Off'} · device local time</Text>
    <View style={{flexDirection:'row',gap:8}}><TextInput value={hour} onChangeText={setHour} keyboardType="number-pad" maxLength={2} accessibilityLabel="Review hour (24 hour)" placeholder="Hour" placeholderTextColor={C.faint} style={{color:C.ink,flex:1,padding:10}}/><TextInput value={minute} onChangeText={setMinute} keyboardType="number-pad" maxLength={2} accessibilityLabel="Review minute" placeholder="Minute" placeholderTextColor={C.faint} style={{color:C.ink,flex:1,padding:10}}/></View>
    <Btn title={review.enabled?'Update review time':'Enable daily review notification'} disabled={busy||!reviewReady||!hour.trim()||!minute.trim()} onPress={()=>{void act(async()=>{const r=await reviewSchedule.saveFromScreen({enabled:true,hour:Number(hour),minute:Number(minute)});setReview(r.settings);setScheduled(r.scheduled);});}}/>
    {review.enabled?<Btn kind="ghost" title="Disable daily notification" disabled={busy} onPress={()=>{void act(async()=>{const r=await reviewSchedule.saveFromScreen({...review,enabled:false});setReview(r.settings);setScheduled(r.scheduled);});}}/>:null}
  </Card>;
}
