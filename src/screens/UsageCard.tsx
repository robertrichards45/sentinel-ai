import React,{useState} from 'react';
import {Text,View} from 'react-native';
import {useSettings} from '../hooks';
import {fetchInstallUsage} from '../ai';
import {InstallUsage} from '../usageCore';
import {Card,Btn,S} from '../ui';
export function UsageCard(){
 const s=useSettings(),[data,setData]=useState<InstallUsage|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[checked,setChecked]=useState('');
 const refresh=async()=>{if(busy)return;setBusy(true);setError('');try{setData(await fetchInstallUsage());setChecked(new Date().toLocaleTimeString());}catch(e:any){setError(String(e?.message??e));}finally{setBusy(false);}};
 return <Card title="AI usage · this installation">
 <Text style={S.dim}>Current server-process counters reset at midnight UTC or redeployment. This is not your provider's invoice or a dollar spending limit.</Text>
 {data?<View style={{gap:4}}>
 <Text style={S.dim}>UTC day {data.day} · last refreshed {checked}</Text>
 <Text style={S.body}>AI requests: {data.aiRequests} / {data.aiLimit}</Text>
 <Text style={S.body}>Voice requests: {data.voiceRequests} / {data.voiceLimit}</Text>
 <Text style={S.body}>Live session tokens: {data.liveTokens} / {data.liveLimit}</Text>
 <Text style={S.body}>Page reads: {data.pageReads}</Text>
 <Text style={S.dim}>Successful answers: {data.fastAnswers} fast · {data.researchAnswers} research</Text>
 <Text style={S.body}>Estimated priced answers: {data.estimatedAnswers?'$'+data.estimatedResponseUsd.toFixed(4):'No priced answers recorded'}</Text>
 <Text style={S.dim}>{data.unknownAnswers} answers lack pricing. Configured prices may be approximate; excludes live audio, speech, transcription, web-search fees, failures and retry costs. Actual cost can be higher.</Text>
 </View>:<Text style={S.dim}>Refresh to load the current snapshot.</Text>}
 <Btn kind="ghost" title={busy?'Refreshing…':'Refresh usage'} disabled={busy||s.privacyMode} onPress={()=>{void refresh();}}/>
 {error?<Text style={S.dim}>{error}</Text>:null}
 </Card>;
}
