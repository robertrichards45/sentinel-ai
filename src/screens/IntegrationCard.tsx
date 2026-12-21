import React,{useState} from 'react';
import {Text,View} from 'react-native';
import {fetchIntegrations,selectIntegration,fetchRepairIntegration,repairIntegrationAction,IntegrationSnapshot,RepairIntegrationSnapshot} from '../ai';
import {Btn,C,Card,Pill,S} from '../ui';

export function IntegrationCard(){
 const [data,setData]=useState<IntegrationSnapshot|null>(null),[repair,setRepair]=useState<RepairIntegrationSnapshot|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const refresh=async()=>{if(busy)return;setBusy(true);setError('');try{const [a,r]=await Promise.all([fetchIntegrations(),fetchRepairIntegration()]);setData(a);setRepair(r);}catch(e:any){setError(String(e?.message??e));}finally{setBusy(false);}};
 const choose=async(provider:string)=>{setBusy(true);setError('');try{await selectIntegration(provider);setBusy(false);await refresh();}catch(e:any){setError(String(e?.message??e));setBusy(false);}};
 const chooseRepair=async(provider:'auto'|'codex'|'claude')=>{setBusy(true);setError('');try{await repairIntegrationAction('select',provider);setBusy(false);await refresh();}catch(e:any){setError(String(e?.message??e));setBusy(false);}};
 const testRepair=async(provider:'codex'|'claude')=>{setBusy(true);setError('');try{await repairIntegrationAction('test',provider);}catch(e:any){setError(String(e?.message??e));}finally{setBusy(false);}};
 const repairControl=async(action:'connect'|'disconnect'|'reconnect',provider:'codex'|'claude')=>{setBusy(true);setError('');try{await repairIntegrationAction(action,provider);await refresh();}catch(e:any){setError(String(e?.message??e));}finally{setBusy(false);}};
 return <Card title="Connected AI services">
  <Text style={S.dim}>Alice uses official server-side APIs. Credentials stay on the server; this screen shows health and failover history only.</Text>
  {data?<>
   <Text style={S.body}>Active provider: {data.activeProvider}{data.selectedProvider?` · manual: ${data.selectedProvider}`:''}</Text>
   {data.providers.map(p=><View key={p.name} style={[S.row,{justifyContent:'space-between'}]}><Text style={S.body}>{p.name}</Text><Pill text={p.configured?p.status:'not configured'} color={p.status==='healthy'?C.mint:p.configured?C.amber:C.sub}/></View>)}
   <Text style={S.dim}>{data.failoverHistory.length?`Recent failovers: ${data.failoverHistory.length}`:'No failovers recorded in this server session.'}</Text>
   {data.providers.filter(p=>p.configured).map(p=><Btn key={p.name} kind="ghost" title={`Use ${p.name}`} disabled={busy} onPress={()=>{void choose(p.name);}}/>)}
   {repair?<View style={{gap:6,borderTopWidth:1,borderColor:C.line,paddingTop:10}}><Text style={S.h2}>Repair routing</Text><Text style={S.dim}>Preferred: {repair.selectedProvider}. Codex is a repository-scoped workflow bridge only when authorized; Claude is shown only when an owner-configured bridge exists.</Text>{repair.connections.map(p=><View key={p.id} style={{gap:4}}><View style={[S.row,{justifyContent:'space-between'}]}><Text style={S.body}>{p.provider}</Text><Pill text={p.connection} color={p.available?C.mint:C.amber}/></View><Text style={S.dim}>{p.authentication} · {p.permissions.length?p.permissions.join(', '):'no permissions granted'}</Text><Text style={S.dim}>{p.note}</Text><View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}><Btn kind="ghost" title="Use" disabled={busy} onPress={()=>{void chooseRepair(p.provider);}}/><Btn kind="ghost" title="Test" disabled={busy} onPress={()=>{void testRepair(p.provider);}}/><Btn kind="ghost" title="Connect" disabled={busy} onPress={()=>{void repairControl('connect',p.provider);}}/><Btn kind="ghost" title="Reconnect" disabled={busy} onPress={()=>{void repairControl('reconnect',p.provider);}}/><Btn kind="ghost" title="Disconnect" disabled={busy} onPress={()=>{void repairControl('disconnect',p.provider);}}/></View></View>)}</View>:null}
  </>:<Text style={S.dim}>Refresh to load provider status.</Text>}
  <Btn kind="ghost" title={busy?'Refreshing…':'Refresh integrations'} disabled={busy} onPress={()=>{void refresh();}}/>
  {error?<Text style={S.dim}>{error}</Text>:null}
 </Card>;
}
