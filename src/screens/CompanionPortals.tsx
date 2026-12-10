import React,{useState} from 'react';
import {Text,View} from 'react-native';
import {useSettings} from '../hooks';
import {updateSettings} from '../settings';
import {safePortalUrl,portalLabel,PortalId} from '../portalCore';
import {openApp} from '../apps';
import {Card,Field,Btn,S} from '../ui';
export function CompanionPortals(){
  const s=useSettings();
  const [va,setVa]=useState(s.companionPortals?.va??''),[mcpd,setMcpd]=useState(s.companionPortals?.mcpd??''),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
  const save=async(id:PortalId,raw:string)=>{if(busy)return;setBusy(true);try{const url=raw.trim()?safePortalUrl(raw):'';if(url===null){setMsg('Use an HTTPS portal address without credentials, query parameters or fragments.');return;}await updateSettings({companionPortals:{...s.companionPortals,[id]:url}});setMsg(url?'Address saved. This opens the portal only.':'Address removed.');}catch{setMsg('Could not save portal address.');}finally{setBusy(false);}};
  return <Card title="Companion apps">
    <Text style={S.dim}>Launch your own approved portal in its browser, then sign in there. Alice does not access records or transfer credentials. Do not enter restricted or work-only addresses on an unauthorized device.</Text>
    {([{id:'va',value:va,change:setVa},{id:'mcpd',value:mcpd,change:setMcpd}] as const).map(x=><View key={x.id} style={{gap:6}}><Field label={portalLabel(x.id)+' address'} value={x.value} onChange={x.change} placeholder="https://…"/><View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}><Btn kind="ghost" title="Save address" disabled={busy} onPress={()=>{void save(x.id,x.value);}}/><Btn kind="ghost" title={'Open '+portalLabel(x.id)} disabled={busy||!safePortalUrl(s.companionPortals?.[x.id])||s.privacyMode} onPress={()=>{void openApp(portalLabel(x.id)).then(setMsg);}}/></View></View>)}
    <Btn kind="ghost" title="Open PatrolAssist AI" onPress={()=>{void openApp('PatrolAssist AI').then(setMsg);}}/>
    {msg?<Text style={S.dim}>{msg}</Text>:null}
  </Card>;
}
