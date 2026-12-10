import React,{useState} from 'react';
import {Alert,Text,TextInput,View} from 'react-native';
import {Person,personConnections} from '../peopleCore';
import {createPersonFromScreen,updatePerson,linkPerson,forgetPerson} from '../people';
import {useSettings} from '../hooks';
import {Card,Btn,Field,S,C} from '../ui';
export function PeopleGraphCard({people}:{people:Person[]}){
 const s=useSettings(),[query,setQuery]=useState(''),[editVersion,setEditVersion]=useState(0),[selected,setSelected]=useState<string|null>(null),[name,setName]=useState(''),[group,setGroup]=useState(''),[notes,setNotes]=useState(''),[target,setTarget]=useState<string|null>(null),[label,setLabel]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const current=people.find(p=>p.id===selected),links=current?personConnections(people,current.id):[];
 const filtered=people.filter(p=>[p.name,p.group??'',...p.notes].some(x=>x.toLowerCase().includes(query.trim().toLowerCase())));
 const run=async(fn:()=>Promise<unknown>)=>{if(busy)return;setBusy(true);setMessage('');try{await fn();}catch(e:any){setMessage(String(e?.message??e));}finally{setBusy(false);}};
 const choose=(p:Person)=>{setSelected(p.id);setEditVersion(p.updated);setName(p.name);setGroup(p.group??'');setNotes(p.notes.join('\n'));setTarget(null);setLabel('');};
 return <Card title={'Personal knowledge graph · '+people.length+' people'}>
 <Text style={S.dim}>Local people records, groups, notes and explicit directional relationships. Alice does not infer family or other relationships automatically.</Text>
 <Field label="Search people, group or notes" value={query} onChange={setQuery}/>
 {filtered.slice(0,50).map(p=><Btn key={p.id} kind="ghost" title={(selected===p.id?'✓ ':'')+p.name+(p.group?' · '+p.group:'')} disabled={busy} onPress={()=>choose(p)}/>)}
 {filtered.length>50?<Text style={S.dim}>First 50 matches. Narrow your search to find other people.</Text>:null}
 {!current?<><Field label="New person's distinguishing name" value={name} onChange={setName}/><Btn title="Add person" disabled={busy||!s.memoryEnabled||!name.trim()} onPress={()=>{void run(async()=>{await createPersonFromScreen(name);setMessage('Person added. Select the new record to edit it.');setName('');});}}/></>:<>
 <Field label="Name" value={name} onChange={setName}/><Field label="Group" value={group} onChange={setGroup}/><Text style={S.dim}>Notes (one per line)</Text><TextInput accessibilityLabel="Person notes" multiline value={notes} onChangeText={setNotes} style={{color:C.ink,borderWidth:1,borderColor:C.line,padding:12,minHeight:90,borderRadius:10,textAlignVertical:"top"}}/>
 <Btn title="Save person details" disabled={busy||!s.memoryEnabled||!name.trim()} onPress={()=>{void run(async()=>{await updatePerson(current.id,{name,group,notes:notes.split('\n').filter(x=>x.trim()),expectedUpdated:editVersion});setSelected(null);setName('');setMessage('Person updated. Select the record again to continue editing.');});}}/>
 <Text style={S.body}>Saved relationships</Text>
 {links.map((edge,i)=><View key={edge.direction+edge.id+i} style={{gap:3}}><Text style={S.body}>{edge.direction==='outgoing'?current.name+' → '+edge.label+' → '+edge.name:edge.name+' → '+edge.label+' → '+current.name}</Text><Btn kind="ghost" title="Remove link" disabled={busy} onPress={()=>{void run(()=>edge.direction==='outgoing'?linkPerson(current.id,edge.id,null):linkPerson(edge.id,current.id,null));}}/></View>)}
 <Text style={S.dim}>Choose another person to add a directional relationship from {current.name}. Search above to narrow candidates.</Text>
 {filtered.filter(p=>p.id!==current.id).slice(0,50).map(p=><Btn key={p.id} kind="ghost" title={(target===p.id?'✓ ':'')+p.name} disabled={busy} onPress={()=>{setTarget(p.id);setLabel(current.relationships?.find(r=>r.targetId===p.id)?.label??'');}}/>)}
 <Field label="Relationship label (e.g. colleague of)" value={label} onChange={setLabel}/>
 <Btn title="Save relationship" disabled={busy||!s.memoryEnabled||!target||!label.trim()} onPress={()=>{void run(async()=>{if(target)await linkPerson(current.id,target,label);setSelected(null);setName('');setTarget(null);setLabel('');setMessage('Relationship saved. Reopen the record to continue editing.');});}}/>
 <Btn kind="ghost" title="Close person" onPress={()=>{setSelected(null);setName('');setGroup('');setNotes('');}}/>
 <Btn kind="danger" title="Delete person" disabled={busy} onPress={()=>Alert.alert('Delete this person?', 'Their notes and all links to this person will be removed.',[{text:'Cancel',style:'cancel'},{text:'Delete',style:'destructive',onPress:()=>{void run(async()=>{await forgetPerson(current.id);setSelected(null);setName('');});}}])}/>
 </>}
 {message?<Text style={S.dim}>{message}</Text>:null}
 </Card>;
}
