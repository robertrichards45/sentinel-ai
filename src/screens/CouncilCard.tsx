import React,{useEffect,useRef,useState} from 'react';
import {Alert,AppState,Text,TextInput,View} from 'react-native';
import {respond,connectionRevision} from '../ai';
import {getSettings,onSettings} from '../settings';
import {useSettings} from '../hooks';
import {runCouncil,councilCost,CouncilReceipt,CouncilRole} from '../councilCore';
import {Btn,Card,C,S} from '../ui';
const labels:Record<CouncilRole,string>={planner:'Planning specialist',reviewer:'Review specialist',council:'Synthesis'};
export function CouncilCard(){
 const s=useSettings(),[expanded,setExpanded]=useState(false),[question,setQuestion]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[receipts,setReceipts]=useState<CouncilReceipt[]>([]);
 const alive=useRef(true),locked=useRef(false),epoch=useRef(0);
 useEffect(()=>{alive.current=true;const off=onSettings(v=>{if(v.privacyMode)epoch.current++;});const sub=AppState.addEventListener('change',st=>{if(st!=='active')epoch.current++;});return()=>{alive.current=false;epoch.current++;off();sub.remove();};},[]);
 const start=async(q:string,token:number)=>{
  const scope=connectionRevision();
  const current=()=>scope===connectionRevision()&&alive.current&&epoch.current===token&&AppState.currentState==='active'&&!getSettings().privacyMode;
  if(!current()){locked.current=false;if(alive.current)setBusy(false);return;}
  setReceipts([]);setMessage('Starting review…');
  try{
   const result=await runCouncil(q,(role,system,text)=>respond(role,system,[],text),current,(role,attempt)=>{if(current())setMessage(labels[role]+' · request '+attempt+' of 3');},receipt=>{if(current())setReceipts(prev=>[...prev,receipt]);});
   if(alive.current)setMessage(result.message);
  }catch(e:any){if(alive.current)setMessage(String(e?.message??e));}
  finally{locked.current=false;if(alive.current)setBusy(false);}
 };
 const approve=()=>{
  if(locked.current||s.privacyMode||AppState.currentState!=='active'||!question.trim()||question.trim().length>3000)return;
  const q=question.trim(),token=++epoch.current,scope=connectionRevision();locked.current=true;setBusy(true);
  const dismiss=()=>{locked.current=false;if(alive.current)setBusy(false);};
  Alert.alert('Run a three-request Council review?','The question is sent separately to planning and review specialists, then their outputs and your question are sent for synthesis. Requests may cost more than a normal answer. No saved personal context, tools or paid voice output are used.',[{text:'Cancel',style:'cancel',onPress:dismiss},{text:'Run review',onPress:()=>{if(scope===connectionRevision())void start(q,token);else{dismiss();setMessage('Server or Privacy settings changed. Review again.');}}}],{cancelable:true,onDismiss:dismiss});
 };
 const costs=councilCost(receipts);
 return <Card title="AI Council · multi-pass review">
 <Text style={S.dim}>Optional, separate from normal conversation. Two independent advisory requests followed by synthesis; models may be the same. Up to three gateway requests; provider failover can add costs. No background work or autonomous actions.</Text>
 <Btn kind="ghost" title={expanded?'Hide Council':'Open Council'} onPress={()=>setExpanded(!expanded)}/>
 {expanded?<><TextInput multiline accessibilityLabel="Council question" placeholder="Question to review" placeholderTextColor={C.faint} editable={!busy} value={question} onChangeText={setQuestion} maxLength={3000} style={{color:C.ink,borderColor:C.line,borderWidth:1,borderRadius:12,padding:10,minHeight:90,textAlignVertical:'top'}}/>
 <Btn title="Review with Council" disabled={busy||s.privacyMode||!question.trim()} onPress={approve}/>
 {busy?<Btn kind="ghost" title="Stop further requests" onPress={()=>{epoch.current++;setMessage('Stopping after any in-flight request.');}}/>:null}
 {message?<Text style={S.dim} accessibilityLiveRegion="polite">{message}</Text>:null}
 {receipts.map(r=><View key={r.role} style={{gap:5,borderTopWidth:1,borderColor:C.line,paddingTop:8}}><Text style={S.body}>{labels[r.role]}</Text><Text style={S.dim}>{r.answer.provider} · {r.answer.model}</Text><Text selectable style={S.body}>{r.answer.text}</Text></View>)}
 {receipts.length?<Text style={S.dim}>{costs.priced?'Estimated priced responses: $'+costs.known.toFixed(4):'No priced responses.'} {costs.unknown} successful responses unpriced. Does not include retries, failures, additional fees or any cancelled in-flight request.</Text>:null}
 </>:null}
 </Card>;
}
