import React,{useEffect,useState} from 'react';
import {Alert,Linking,Text,View} from 'react-native';
import {useSettings} from '../hooks';
import {pageWatch} from '../pageWatch';
import {PageWatch,watchUrl} from '../pageWatchCore';
import {Btn,Card,Field,S} from '../ui';
export function PageWatchCard(){
 const s=useSettings(),[items,setItems]=useState<PageWatch[]>([]),[ready,setReady]=useState(false),[busy,setBusy]=useState(false),[title,setTitle]=useState(''),[url,setUrl]=useState(''),[message,setMessage]=useState(''),[expanded,setExpanded]=useState(false),[editing,setEditing]=useState<string|null>(null),[phrase,setPhrase]=useState('');
 useEffect(()=>{let alive=true;const off=pageWatch.on(v=>{if(alive)setItems(v);});pageWatch.list().then(v=>{if(alive){setItems(v);setReady(true);}}).catch(e=>{if(alive)setMessage(String(e?.message??e));});return()=>{alive=false;off();};},[]);
 const run=async(fn:()=>Promise<void>)=>{if(busy)return;setBusy(true);setMessage('');try{await fn();}catch(e:any){setMessage(String(e?.message??e));}finally{setBusy(false);}};
 return <Card title="Watchtower · public pages">
 <Text style={S.dim}>Manual or opt-in foreground checks compare the readable excerpt of a public webpage (up to 60,000 characters). Changes may be routine website updates, not relevant news. No AI calls, login pages or background polling. Automatic checks run only while Alice is open; missed checks are not guaranteed to occur at the scheduled time. The page address is sent to Alice's server when you check.</Text>
 <Text style={S.body}>{items.length} pages · {items.reduce((n,w)=>n+w.unreviewed,0)} unreviewed change observations</Text>
 <Btn kind="ghost" title={expanded?'Hide page watches':'Manage page watches'} onPress={()=>setExpanded(!expanded)}/>
 {expanded?<>{items.map(w=><View key={w.id} style={{gap:5,paddingVertical:8}}>
 <Text style={S.body}>{w.title}{w.unreviewed?' · '+w.unreviewed+' unreviewed':''}</Text>
 <Text style={S.dim}>{w.url}</Text><Text style={S.dim}>{w.checked?'Last successful check '+new Date(w.checked).toLocaleString():'No baseline yet.'}{w.changed?' · last change '+new Date(w.changed).toLocaleString():''}</Text>
 <Text style={S.dim}>{w.intervalHours?'Automatic checks every '+w.intervalHours+' hours while open':'Manual checks only'}{w.lastFailure?' · last attempt failed; previous baseline retained':''}</Text>
 <Text style={S.dim}>{w.phrase?'Phrase: '+w.phrase+' · '+(w.phraseCount===undefined?'baseline pending':w.phraseCount+' matches'):'Alert on any readable-text change'}</Text>
 {w.phraseChange?<><Text style={S.body}>Last phrase count change: {w.phraseChange.before} → {w.phraseChange.after}</Text>{w.phraseChange.excerpt?<Text style={S.dim}>{w.phraseChange.excerpt}</Text>:null}</>:null}
 {editing===w.id?<><Field label="Literal phrase (blank = any change)" value={phrase} onChange={setPhrase}/><Text style={S.dim}>Only count changes in this case-insensitive phrase. A new phrase establishes a baseline on the next successful check. Existing alert counts are preserved. This is not semantic analysis.</Text><Btn title="Save criterion" disabled={busy} onPress={()=>{void run(async()=>{setItems(await pageWatch.setPhrase(w.id,phrase));setEditing(null);setMessage('Watch criterion saved.');});}}/><Btn kind="ghost" title="Cancel" onPress={()=>setEditing(null)}/></>:<Btn kind="ghost" title="Edit change criterion" disabled={busy} onPress={()=>{setEditing(w.id);setPhrase(w.phrase??'');}}/>}
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{[0,6,12,24].map(hours=><Btn key={hours} kind="ghost" title={((w.intervalHours??0)===hours?'✓ ':'')+(hours?hours+'h':'Manual')} disabled={busy||!!hours&&s.privacyMode} onPress={()=>{if(hours)Alert.alert('Enable foreground page checks?', 'The public address will be sent to Alice’s server when due while the app is open. No background checks.',[{text:'Cancel',style:'cancel'},{text:'Enable',onPress:()=>{void run(async()=>{setItems(await pageWatch.schedule(w.id,hours));});}}]);else void run(async()=>{setItems(await pageWatch.schedule(w.id,0));});}}/>)}</View>
 <View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>
 <Btn kind="ghost" title="Check page" disabled={busy||s.privacyMode} onPress={()=>{void run(async()=>{const r=await pageWatch.check(w.id);setItems(r.items);setMessage(r.status);});}}/>
 <Btn kind="ghost" title="Open source" disabled={s.privacyMode||busy} onPress={()=>{void run(async()=>{if(!watchUrl(w.url))throw Error('Invalid source address.');await Linking.openURL(w.url);});}}/>
 {w.unreviewed?<Btn kind="ghost" title="Mark reviewed" disabled={busy} onPress={()=>{void run(async()=>setItems(await pageWatch.review(w.id)));}}/>:null}
 <Btn kind="ghost" title="Remove" disabled={busy} onPress={()=>Alert.alert('Remove page watch?',w.title,[{text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:()=>{void run(async()=>setItems(await pageWatch.remove(w.id)));}}])}/>
 </View></View>)}
 <Field label="Watch name" value={title} onChange={setTitle}/><Field label="Public page address" value={url} onChange={setUrl} placeholder="https://…"/>
 <Btn title="Add public page" disabled={!ready||busy||!title.trim()||!watchUrl(url)} onPress={()=>{void run(async()=>{setItems(await pageWatch.add(title,url));setTitle('');setUrl('');setMessage('Page added. Check it to establish a baseline.');});}}/>
 </>:null}
 {message?<Text style={S.dim} accessibilityLiveRegion="polite">{message}</Text>:null}
 </Card>;
}
