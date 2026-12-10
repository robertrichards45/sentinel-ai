import React,{useEffect,useState} from 'react';
import {Alert,Text,TextInput,View} from 'react-native';
import {watchtower} from '../watchtower';
import {assignments} from '../assignments';
import {WatchStore,WatchKind,emptyWatch,kindLabel,watchKinds} from '../watchCore';
import {Btn,Card,C,F,S} from '../ui';
export function WatchtowerCard(){
  const [state,setState]=useState<WatchStore>(emptyWatch),[loaded,setLoaded]=useState(false),[busy,setBusy]=useState(false),[err,setErr]=useState(''),[title,setTitle]=useState(''),[kind,setKind]=useState<WatchKind>('due_soon'),[days,setDays]=useState('3'),[expanded,setExpanded]=useState(false);
  useEffect(()=>{let alive=true;const sub=watchtower.on(s=>{if(alive){setState(s);setLoaded(true);}});
    const refresh=()=>{watchtower.check().then(s=>{if(alive){setState(s);setLoaded(true);}}).catch(e=>{if(alive)setErr(String(e?.message??e));});};
    refresh();const changes=assignments.on(()=>refresh());const interval=setInterval(refresh,60000);
    return()=>{alive=false;sub();changes();clearInterval(interval);};
  },[]);
  const act=async(fn:()=>Promise<unknown>)=>{if(busy)return;setBusy(true);setErr('');try{await fn();}catch(e:any){setErr(String(e?.message??e));}finally{setBusy(false);}};
  const alerts=state.alerts.filter(a=>!a.reviewed).sort((a,b)=>b.date.localeCompare(a.date));
  return <Card title="Watchtower · local rules">
    <Text style={S.dim}>Assignment alerts only. Checks while Alice is open or on request. No external monitoring or background notifications.</Text>
    <Text style={S.body}>{loaded?state.rules.filter(r=>r.state==='active').length+' enabled · '+alerts.length+' unreviewed':'Loading…'}</Text>
    {state.capacityReached?<Text style={{color:C.red}}>Alert storage limit reached. Some matches were not recorded; remove an obsolete rule to free space.</Text>:null}
    <Text style={S.dim}>{state.lastCheck?'Last local review: '+state.lastCheck:'No local review recorded.'}</Text>
    <Btn kind="ghost" title="Check now" disabled={!loaded||busy} onPress={()=>{void act(async()=>setState(await watchtower.check()));}}/>
    {alerts.slice(0,expanded?50:3).map(a=><View key={a.id} style={{gap:4,paddingVertical:6}}>
      <Text style={S.body}>{a.title}</Text><Text style={S.dim}>{a.reason} · observed {a.date}</Text>
      <Btn kind="ghost" title="Mark reviewed" disabled={busy} onPress={()=>{void act(()=>watchtower.review(a.id));}}/>
    </View>)}
    {alerts.length>3?<Btn kind="ghost" title={expanded?'Show fewer alerts':'Show more alerts'} onPress={()=>setExpanded(!expanded)}/>:null}
    {state.rules.map(r=><View key={r.id} style={{gap:4,paddingVertical:8}}>
      <Text style={{fontFamily:F.semibold,color:C.ink}}>{r.title} · {r.state}</Text>
      <Text style={S.dim}>{kindLabel(r.kind)}{r.kind!=='overdue'?' · '+r.days+' days':''}{r.expires?' · expires '+r.expires:''}</Text>
      <View style={{flexDirection:'row',gap:8}}>
        <Btn kind="ghost" title={r.state==='active'?'Pause':'Enable'} disabled={busy} onPress={()=>{if(r.state==='active'){void act(()=>watchtower.stateFromScreen(r.id,'paused'));return;}Alert.alert('Enable local automation?',r.title+'\n'+kindLabel(r.kind)+'\nOnly checks local assignments; no external actions.',[{text:'Cancel',style:'cancel'},{text:'Enable',onPress:()=>{void act(async()=>{await watchtower.stateFromScreen(r.id,'active');await watchtower.check();});}}]);}}/>
        <Btn kind="ghost" title="Remove" disabled={busy} onPress={()=>Alert.alert('Remove rule and its alert history?',r.title,[{text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:()=>{void act(()=>watchtower.removeFromScreen(r.id));}}])}/>
      </View>
    </View>)}
    {err?<Text style={{color:C.red}}>{err}</Text>:null}
    <TextInput value={title} onChangeText={setTitle} placeholder="New automation name" placeholderTextColor={C.faint} accessibilityLabel="Automation name" maxLength={120} style={{color:C.ink,padding:10,borderWidth:1,borderColor:C.faint,borderRadius:12}}/>
    {watchKinds.map(k=><Btn key={k} kind="ghost" title={(kind===k?'✓ ':'')+kindLabel(k)} onPress={()=>setKind(k)} disabled={busy}/>)}
    {kind!=='overdue'?<TextInput value={days} onChangeText={setDays} keyboardType="number-pad" maxLength={2} accessibilityLabel="Number of days" placeholder="Days (1–30)" placeholderTextColor={C.faint} style={{color:C.ink,padding:10,borderWidth:1,borderColor:C.faint,borderRadius:12}}/>:null}
    <Btn title="Create draft rule" disabled={!loaded||busy||!title.trim()} onPress={()=>{void act(async()=>{await watchtower.draft({title,kind,days:kind==='overdue'?3:Number(days)});setTitle('');});}}/>
  </Card>;
}
