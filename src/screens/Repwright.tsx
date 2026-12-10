import React,{useEffect,useRef,useState} from 'react';
import {Alert,Platform,Text,View} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import {File} from 'expo-file-system';
import {openApp} from '../apps';
import {importDecisionText,repwrightSchedule,trainingDay,trainingActivity,TrainingImport,TRAINING_DAYS} from '../repwrightCore';
import {localDate} from '../assignmentCore';
import {readTrainingImport,previewTrainingImport,saveTrainingImport,clearTrainingImport,onTrainingImport,TrainingPreview} from '../repwrightBridge';
import {useSettings} from '../hooks';
import {contextRevision,updateSettings} from '../settings';
import {clockText,parseQuietClock} from '../quietHoursCore';
import {TrainingCalendarCard} from './TrainingCalendarCard';
import {Btn,Card,Field,S} from '../ui';

export function Repwright(){
 const s=useSettings(),[data,setData]=useState<TrainingImport|null>(null),[preview,setPreview]=useState<TrainingPreview|null>(null),[status,setStatus]=useState(''),[showPlan,setShowPlan]=useState(false),[busy,setBusy]=useState(true),[invalid,setInvalid]=useState(false);
 const boundary=Number.isInteger(s.trainingBoundaryMinute)&&s.trainingBoundaryMinute>=0&&s.trainingBoundaryMinute<1440?s.trainingBoundaryMinute:0;
 const [clock,setClock]=useState(clockText(boundary));
 const mounted=useRef(false),locked=useRef(false);
 const load=async()=>{try{const v=await readTrainingImport();if(mounted.current){setData(v);setInvalid(false);}}catch{if(mounted.current){setData(null);setInvalid(true);setStatus('Saved summary could not be read. It was not overwritten. Clear it explicitly before replacing.');}}};
 useEffect(()=>{mounted.current=true;void load().finally(()=>{if(mounted.current)setBusy(false);});const off=onTrainingImport(()=>{void load();});return()=>{mounted.current=false;off();};},[]);
 useEffect(()=>setClock(clockText(boundary)),[boundary]);
 useEffect(()=>{setPreview(null);},[s.conversationScope]);
 const run=async(fn:()=>Promise<void>)=>{if(locked.current)return;locked.current=true;setBusy(true);setStatus('');try{await fn();}catch(e:any){if(mounted.current)setStatus(String(e?.message??e));}finally{locked.current=false;if(mounted.current)setBusy(false);}};
 const importTraining=()=>void run(async()=>{
  const scope=contextRevision();setPreview(null);
  let picked:File|undefined;
  try{
   const result=await DocumentPicker.getDocumentAsync({type:'*/*',copyToCacheDirectory:true});
   if(result.canceled)return;
   const asset=result.assets[0];if(!asset)return;
   picked=new File(asset.uri);
   if(scope!==contextRevision()||!mounted.current)return;
   if(!asset.name.toLowerCase().endsWith('.json'))throw Error('Choose the .json file exported by BeyondRep.');
   if(picked.size>20*1024*1024)throw Error('Choose the smaller Export for Alice file (20 MB maximum).');
   const p=await previewTrainingImport(await picked.text());
   if(scope!==contextRevision()||!mounted.current)return;
   setPreview(p);setStatus(importDecisionText(p.decision));
  }finally{try{if(picked?.exists)picked.delete();}catch{}}
 });
 const savePreview=()=>{const p=preview;if(!p)return;void run(async()=>{const next=await saveTrainingImport(p);setData(next);setPreview(null);setShowPlan(false);setStatus('Training summary imported on this device.');});};
 const clear=()=>Alert.alert('Clear imported BeyondRep summary?','This removes Alice’s local copy only. It does not delete workouts in BeyondRep.',[{text:'Cancel',style:'cancel'},{text:'Clear',style:'destructive',onPress:()=>{void run(async()=>{await clearTrainingImport();setData(null);setInvalid(false);setPreview(null);setShowPlan(false);setStatus('Local training summary cleared.');});}}]);
 const summary=data?.summary,schedule=summary?repwrightSchedule(summary,new Date(),boundary):null,activity=data?trainingActivity(data,boundary):null;
 return <><Card title="BeyondRep">
  <Text style={S.dim}>Read-only file handoff. In BeyondRep, use Export for Alice, then preview the file here. No live account connection or changes to workouts.</Text>
  <Field label="Alice workout day starts (HH:MM)" value={clock} onChange={setClock}/>
  <Btn kind="ghost" title="Save local workout-day boundary" disabled={busy} onPress={()=>{const minute=parseQuietClock(clock);if(minute===null){setStatus('Enter a valid 24-hour time.');return;}void run(async()=>{await updateSettings({trainingBoundaryMinute:minute});setStatus('Local boundary saved. Match this manually to BeyondRep.');});}}/>
  <Text style={S.dim}>Alice's workout day: {localDate(trainingDay(new Date(),boundary))} · {clockText(boundary)} cutoff. BeyondRep's current export does not include its day-start setting.</Text>
  {summary?<View style={{gap:5}}>
   <Text style={S.dim}>Exported {new Date(summary.exported).toLocaleString()} · imported, not live sync</Text>
   {Date.now()-Date.parse(summary.exported)>=2*86400000?<Text style={S.dim}>This export is at least two days old. Refresh from BeyondRep before relying on the schedule.</Text>:null}
   {schedule?.today.length?<Text style={S.body}>Scheduled for workout day: {schedule.today.join(', ')}</Text>:null}
   {schedule?.next?<Text style={S.dim}>Next: {schedule.next.names.join(', ')} · {schedule.next.date}</Text>:null}
   <Text style={S.body}>{summary.program?[summary.program.name,summary.program.weeksTotal?summary.program.weeksTotal+' weeks':'',summary.startDate?'starts '+summary.startDate:''].filter(Boolean).join(' · '):'No active training program in this export.'}</Text>
   {!!summary.program?.blocks.length?<Btn kind="ghost" title={showPlan?'Hide schedule':'Show schedule'} onPress={()=>setShowPlan(!showPlan)}/>:null}
   {showPlan&&summary.program?.blocks.map((b,i)=><View key={i}><Text style={S.body}>{b.name}{b.weeks.length?' · Weeks '+b.weeks.join(', '):''}</Text>{b.days.map((day,j)=><Text style={S.dim} key={j}>{TRAINING_DAYS[day.dow]} · {day.name}</Text>)}</View>)}
   <Text style={S.body}>{summary.sessionCount} imported workout records</Text>
   {summary.latest?<Text style={S.dim}>Latest: {summary.latest.name} · {new Date(summary.latest.start).toLocaleDateString()}{summary.latest.setCount!==null?' · '+summary.latest.setCount+' working sets':''}</Text>:null}
   {activity?<><Text style={S.body}>Seven workout days ending at export</Text><Text style={S.dim}>{activity.from} – {activity.to} · {activity.workouts} logged workouts across {activity.days} days · {activity.knownSets} known working sets{activity.unknownSets?' ('+activity.unknownSets+' workouts lack set counts)':''}</Text></>:null}
  </View>:null}
  {preview?<View style={{gap:5}}><Text style={S.body}>Import preview</Text><Text style={S.dim}>{new Date(preview.incoming.summary.exported).toLocaleString()} · {preview.incoming.summary.program?.name??'No active program'} · {preview.incoming.summary.sessionCount} workout records</Text><Text style={S.dim}>{importDecisionText(preview.decision)} Only program, schedule and reduced session fields will be kept.</Text><Btn title="Confirm import" disabled={busy||!['new','replace'].includes(preview.decision)} onPress={savePreview}/><Btn kind="ghost" title="Discard preview" onPress={()=>setPreview(null)} disabled={busy}/></View>:null}
  <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>
   <Btn kind="ghost" title="Preview training file" disabled={busy||invalid} onPress={importTraining}/>
   {Platform.OS==='ios'?<><Btn kind="ghost" title="Open BeyondRep" onPress={()=>{void openApp('BeyondRep').then(setStatus);}}/><Btn kind="ghost" title="Open Coach check-in" onPress={()=>{void openApp('BeyondRep Coach').then(setStatus);}}/></>:null}
   {summary||invalid?<Btn kind="ghost" title="Clear summary" disabled={busy} onPress={clear}/>:null}
  </View>
  {status?<Text style={S.dim} accessibilityLiveRegion="polite">{status}</Text>:null}
 </Card>{data?<TrainingCalendarCard key={data.summary.exported+':'+boundary} data={data} boundary={boundary}/>:null}</>;
}
