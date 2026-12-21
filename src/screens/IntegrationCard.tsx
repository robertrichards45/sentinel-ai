import React,{useState} from 'react';
import {Text,View} from 'react-native';
import {fetchIntegrations,selectIntegration,IntegrationSnapshot} from '../ai';
import {Btn,C,Card,Pill,S} from '../ui';

export function IntegrationCard(){
 const [data,setData]=useState<IntegrationSnapshot|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const refresh=async()=>{if(busy)return;setBusy(true);setError('');try{setData(await fetchIntegrations());}catch(e:any){setError(String(e?.message??e));}finally{setBusy(false);}};
 const choose=async(provider:string)=>{setBusy(true);setError('');try{await selectIntegration(provider);setBusy(false);await refresh();}catch(e:any){setError(String(e?.message??e));setBusy(false);}};
 return <Card title="Connected AI services">
  <Text style={S.dim}>Alice uses official server-side APIs. Credentials stay on the server; this screen shows health and failover history only.</Text>
  {data?<>
   <Text style={S.body}>Active provider: {data.activeProvider}{data.selectedProvider?` · manual: ${data.selectedProvider}`:''}</Text>
   {data.providers.map(p=><View key={p.name} style={[S.row,{justifyContent:'space-between'}]}><Text style={S.body}>{p.name}</Text><Pill text={p.configured?p.status:'not configured'} color={p.status==='healthy'?C.mint:p.configured?C.amber:C.sub}/></View>)}
   <Text style={S.dim}>{data.failoverHistory.length?`Recent failovers: ${data.failoverHistory.length}`:'No failovers recorded in this server session.'}</Text>
   {data.providers.filter(p=>p.configured).map(p=><Btn key={p.name} kind="ghost" title={`Use ${p.name}`} disabled={busy} onPress={()=>{void choose(p.name);}}/>)}
  </>:<Text style={S.dim}>Refresh to load provider status.</Text>}
  <Btn kind="ghost" title={busy?'Refreshing…':'Refresh integrations'} disabled={busy} onPress={()=>{void refresh();}}/>
  {error?<Text style={S.dim}>{error}</Text>:null}
 </Card>;
}
