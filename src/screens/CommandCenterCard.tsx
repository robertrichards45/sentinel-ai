import React,{useEffect,useRef,useState} from 'react';
import {AppState,Text,View} from 'react-native';
import {assignments} from '../assignments';
import {watchtower} from '../watchtower';
import {pageWatch} from '../pageWatch';
import {readCommandCenter} from '../commandCenter';
import {commandCenter,focusAreas,focusChoice,FocusArea} from '../commandCenterCore';
import {useSettings} from '../hooks';
import {updateSettings} from '../settings';
import {speak} from '../voice';
import {commandCenterText} from '../commandCenterCore';
import {Btn,Card,C,S} from '../ui';
export function CommandCenterCard(){
 const s=useSettings(),[data,setData]=useState<ReturnType<typeof commandCenter>|null>(null),[hours,setHours]=useState(4),[err,setErr]=useState(''),[detail,setDetail]=useState(false);
 const seq=useRef(0),alive=useRef(false);
 const refresh=()=>{const n=++seq.current;void readCommandCenter().then(v=>{if(alive.current&&n===seq.current)setData(v);}).catch(()=>{if(alive.current&&n===seq.current){setData(null);setErr('Unable to refresh local review.');}});};
 useEffect(()=>{alive.current=true;const off=[assignments.on(refresh),watchtower.on(refresh),pageWatch.on(refresh)];const sub=AppState.addEventListener('change',st=>{if(st==='active')refresh();});const t=setInterval(()=>{if(AppState.currentState==='active')refresh();},60000);refresh();return()=>{alive.current=false;seq.current++;off.forEach(fn=>fn());sub.remove();clearInterval(t);};},[]);
 useEffect(refresh,[s.dashboardFocus]);
 const setFocus=(area:FocusArea)=>{setErr('');void updateSettings({dashboardFocus:focusChoice(area,hours,Date.now())}).catch(()=>setErr('Focus changed for this session, but saving failed.'));};
 return <Card title="Life Command Center">
 <Text style={S.dim}>On-device overview of tracked responsibilities and saved monitoring observations. Calendar is shown separately below. Saved counts do not prove that monitored pages are current. No new internet checks or AI calls.</Text>
 <Text style={S.body}>{data?data.total===null?'Assignments unavailable':data.total+' active assignments · '+data.overdue+' overdue · '+data.followUps+' follow-ups due · '+data.blocked+' blocked':'Loading local review…'}</Text>
 {data?<Text style={S.body}>{data.localAlerts===null?'Local alerts unavailable':data.localAlerts+' local alerts'} · {data.pageAlerts===null?'Page watches unavailable':data.pageAlerts+' page-change observations'}</Text>:null}
 {data?.pageFailures||data?.uncheckedPages?<Text style={{color:C.amber}}>{data.pageFailures??0} failed last attempts · {data.uncheckedPages??0} pages without a successful baseline</Text>:null}
 {data?.unavailable.length?<Text style={{color:C.amber}}>Incomplete: {data.unavailable.join(', ')}</Text>:null}
 <Text style={S.dim}>Dashboard focus: {data?.focus??'all'}. {data&&data.focus!=='all'&&s.dashboardFocus?'Expires '+new Date(s.dashboardFocus.expiresAt).toLocaleString()+'. ':''}Global overdue and alert counts stay visible. This is a display filter, not workspace isolation or activity detection.</Text>
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{[1,4,8].map(h=><Btn key={h} kind="ghost" title={(hours===h?'✓ ':'')+h+'h'} onPress={()=>setHours(h)}/>)}</View>
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>{focusAreas.map(a=><Btn key={a} kind="ghost" title={(data?.focus===a?'✓ ':'')+a} onPress={()=>setFocus(a)}/>)}</View>
 <Text style={S.body}>Priority queue {data&&data.focus!=='all'?'· '+data.focus:''}</Text>
 {data?.priorities.length?data.priorities.map(x=><View key={x.id} style={{gap:3,paddingTop:6,borderTopWidth:1,borderColor:C.line}}><Text style={S.body}>{x.title}</Text><Text style={[S.dim,{color:x.blocked||x.rank===0?C.amber:C.sub}]}>{x.area}{x.reasons.length?' · '+x.reasons.join(' · '):''}</Text>{detail&&x.nextStep?<Text style={S.dim}>Next: {x.nextStep}</Text>:null}</View>):data?<Text style={S.dim}>{data.total===null?'No verified assignment data.':'No active assignments in this focus.'}</Text>:null}
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}><Btn kind="ghost" title={detail?'Hide next steps':'Show next steps'} onPress={()=>setDetail(!detail)}/><Btn kind="ghost" title="Refresh" onPress={refresh}/><Btn kind="ghost" title="Read review aloud" disabled={!data} onPress={()=>{if(data)void speak(commandCenterText(data),undefined,undefined,true);}}/></View>
 {err?<Text style={S.dim}>{err}</Text>:null}
 </Card>;
}
