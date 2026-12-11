import React, { useEffect, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, Share, Text, View } from 'react-native';
import { photoToPlanner } from '../photoFile';
import { scanDocument } from '../docScan';
import { runAction } from '../actions';
import { validateAction, Action } from '../intents';
import { speak } from '../voice';
import { listPeople, onPeople } from '../people';
import type { Person } from '../peopleCore';
import {PeopleGraphCard} from './PeopleGraphCard';
import { listMeetings, onMeetings, deleteMeeting, resummarize, Meeting, takingNotes, startNotes } from '../meetingNotes';
import { memory } from '../memory';
import { useMemory, useSettings } from '../hooks';
import { updateSettings } from '../settings';
import { Btn, C, Card, F, Glass, Ionicons, S, Toggle, Field, Title, tick } from '../ui';

export default function Memory() {
  const m = useMemory();
  const s = useSettings();
  const [fact, setFact] = useState('');
  const [section,setSection]=useState<'facts'|'people'|'meetings'|'notes'|'controls'>('facts');
  const [noteDraft,setNoteDraft]=useState('');
  const [noteSearch,setNoteSearch]=useState('');
  const [noteLimit,setNoteLimit]=useState(30);
  const [search,setSearch]=useState('');
  const [editing,setEditing]=useState<string|null>(null);
  const [edit,setEdit]=useState('');
  const [error,setError]=useState('');
  const run=async(fn:()=>Promise<unknown>)=>{setError('');try{await fn();}catch(e:any){setError(String(e?.message??e));}};
  const filtered=m.facts.filter(f=>!search.trim()||f.text.toLowerCase().includes(search.trim().toLowerCase()));
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMsg, setPhotoMsg] = useState('');
  const filePhoto = async (lib: boolean) => {
    setPhotoBusy(true); setPhotoMsg('Reading the picture…');
    try {
      const out = await photoToPlanner('auto', lib, (x) => { const v = validateAction(x, []); return v ? runAction(v as Action) : Promise.resolve('That did not work.'); });
      setPhotoMsg(out); speak(out).catch(() => {});
    } catch (e: any) { setPhotoMsg(String(e?.message ?? e)); }
    finally { setPhotoBusy(false); }
  };
  useEffect(() => { const load = () => listPeople().then((l) => setPeople(l.slice().sort((a, b) => a.name.localeCompare(b.name)))).catch(e=>setError(String(e?.message??e))); load(); return onPeople(load); }, []);
  useEffect(() => { const load = () => listMeetings().then((l) => setMeetings(l.slice().reverse())); load(); return onMeetings(load); }, []);

  return (
    <ScrollView style={S.screen} contentContainerStyle={S.pad} keyboardShouldPersistTaps="handled">
      <Text style={{fontFamily:F.semibold,fontSize:11,letterSpacing:2,color:C.cyan}}>ALICE / YOUR KNOWLEDGE</Text>
      <Title sub="Your saved information, organized in one place.">Memory</Title>
      <Glass radius={24} style={{padding:16,gap:10}}>
        <Text style={S.h2}>Your personal knowledge</Text>
        <Text style={S.dim}>{s.memoryEnabled?'Personal memory is enabled.':'Personal memory is disabled. Existing saved records remain available.'}</Text>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:10}}>
          {([{id:'facts',title:'Facts',count:m.facts.length,icon:'bookmark-outline',color:C.cyan},{id:'people',title:'People',count:people.length,icon:'people-outline',color:C.violet},{id:'meetings',title:'Meetings',count:meetings.length,icon:'mic-outline',color:C.pink},{id:'notes',title:'Notes',count:m.notes.length,icon:'document-text-outline',color:C.mint}] as const).map(item=><Pressable key={item.id} accessibilityRole="button" accessibilityLabel={item.title+', '+item.count} accessibilityState={{selected:section===item.id}} onPress={()=>{tick('select');setSection(item.id);}} style={{flexBasis:'46%',flexGrow:1,minHeight:78}}><Glass radius={18} style={{padding:12,gap:5,borderColor:section===item.id?item.color:C.glassBorder}}><Ionicons name={item.icon} size={20} color={item.color}/><Text style={{fontFamily:F.display,fontSize:22,color:C.ink}}>{item.count}</Text><Text style={S.dim}>{item.title}</Text></Glass></Pressable>)}
        </View>
        <Btn kind="ghost" icon="shield-checkmark-outline" title="Memory & privacy controls" onPress={()=>setSection('controls')}/>
      </Glass>
      {error?<Text accessibilityLiveRegion="polite" style={{color:C.red}}>{error}</Text>:null}
      {section==='facts'?<>
      <Card title={`Remembered facts (${m.facts.length})`}>
        {memory.problem()?<Text style={S.dim}>{memory.problem()}</Text>:null}
        <Field label="Search facts" value={search} onChange={setSearch} placeholder="Search saved memory"/>
        {filtered.length ? filtered.map((f) => (
          <View key={f.id} style={[S.row, { justifyContent: 'space-between' }]}>
            <View style={{flex:1,gap:5}}><Text style={S.body}>{f.text}</Text><Text style={S.dim}>{f.source==='learned'?'Learned from conversation':f.source==='user'?'User saved or edited':'Saved before source tracking'} · {new Date(f.updated??f.created).toLocaleDateString()}</Text>{editing===f.id?<><Field label="Correct fact" value={edit} onChange={setEdit}/><Btn title="Save correction" disabled={!edit.trim()} onPress={()=>{void run(async()=>{await memory.editFact(f.id,edit);setEditing(null);});}}/><Btn kind="ghost" title="Cancel" onPress={()=>setEditing(null)}/></>:<Btn kind="ghost" title="Edit" onPress={()=>{setEdit(f.text);setEditing(f.id);}}/>}</View>
            <Btn kind="ghost" title="✕" onPress={() => Alert.alert('Delete this fact?',f.text,[{text:'Cancel',style:'cancel'},{text:'Delete',style:'destructive',onPress:()=>{void run(()=>memory.deleteFact(f.id));}}])} />
          </View>
        )) : <Text style={S.dim}>{search.trim()?'No matching facts.':'No saved facts yet.'}</Text>}
        <Field label="Add a fact" value={fact} onChange={setFact} placeholder="e.g. I'm allergic to penicillin" />
        <Btn title="Add" disabled={!fact.trim()||!s.memoryEnabled||!!memory.problem()} onPress={() => { void run(async()=>{await memory.remember(fact.trim());setFact('');}); }} />
      </Card>

      </>:null}
      {section==='people'?<>
      <PeopleGraphCard people={people} />

      </>:null}
      {section==='meetings'?<>
      <Card title={`Meeting notes (${meetings.length})`}>
        {meetings.length ? meetings.slice(0, 30).map((mt) => (
          <View key={mt.id} style={{ gap: 6 }}>
            <Btn kind="ghost" title={`${open === mt.id ? '▾' : '▸'} ${mt.title} · ${new Date(mt.started).toLocaleDateString()}${mt.ended ? '' : ' (recording)'}`} onPress={() => setOpen(open === mt.id ? null : mt.id)} />
            {open === mt.id ? (
              <View style={{ gap: 6 }}>
                <Text style={S.body}>{mt.summary || (mt.ended ? 'No summary yet.' : 'Still recording…')}</Text>
                <View style={[S.row, { gap: 8, flexWrap: 'wrap' }]}>
                  <Btn kind="ghost" title="Share" onPress={() => Share.share({ message: `${mt.title}\n${new Date(mt.started).toLocaleString()}\n\n${mt.summary ?? ''}\n\nTranscript:\n${mt.transcript}` })} />
                  {mt.ended && mt.transcript && !mt.summary ? <Btn kind="ghost" title="Write summary" onPress={() => resummarize(mt.id).catch(() => Alert.alert('Could not write the summary', 'Check your internet and try again.'))} /> : null}
                  {mt.ended ? <Btn kind="ghost" title="Delete" onPress={() => Alert.alert('Delete these notes?', mt.title, [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => deleteMeeting(mt.id) }])} /> : null}
                </View>
              </View>
            ) : null}
          </View>
        )) : <Text style={S.dim}>Say "Alice, take notes" at the start of a meeting. Press the glasses button or tap Stop notes when it's over.</Text>}
        {!takingNotes() ? <Btn title="Start taking notes" onPress={() => startNotes().catch((e) => Alert.alert('Could not start', String(e?.message ?? e)))} /> : null}
      </Card>

      </>:null}
      {section==='notes'?<>
      <Card title={`Notes & photos (${m.notes.length})`}>
        <View style={[S.row, { gap: 8, flexWrap: 'wrap' }]}>
          <Btn title="📷 Photo to calendar or notes" disabled={photoBusy} onPress={() => filePhoto(false)} />
          <Btn kind="ghost" title="From my photos" disabled={photoBusy} onPress={() => filePhoto(true)} />
          <Btn kind="ghost" title="📄 Scan a document" disabled={photoBusy} onPress={async () => { setPhotoBusy(true); setPhotoMsg('Scanning…'); try { const o = await scanDocument(); setPhotoMsg(o); speak(o).catch(() => {}); } catch (e: any) { setPhotoMsg(String(e?.message ?? e)); } finally { setPhotoBusy(false); } }} />
        </View>
        {photoMsg ? <Text style={S.dim}>{photoMsg}</Text> : null}
        <Field label="Write a note" value={noteDraft} onChange={setNoteDraft} placeholder="Something to remember"/>
        <Btn title="Save note" disabled={!noteDraft.trim()||!!memory.problem()} onPress={()=>{void run(async()=>{await memory.note(noteDraft.trim());setNoteDraft('');});}}/>
        <Field label="Search notes" value={noteSearch} onChange={v=>{setNoteSearch(v);setNoteLimit(30);}} placeholder="Find saved notes"/>
        {m.notes.slice().reverse().filter(n=>n.text.toLowerCase().includes(noteSearch.trim().toLowerCase())).slice(0,noteLimit).map((n) => (
          <View key={n.id} style={[S.row, { alignItems: 'flex-start', gap: 8 }]}>
            {n.image ? <Image source={{ uri: n.image }} style={{ width: 56, height: 56, borderRadius: 8 }} accessibilityLabel="Photo for this note" /> : null}
            <Text style={[S.body, { flex: 1 }]}>{n.text} <Text style={S.dim}>({new Date(n.created).toLocaleDateString()})</Text></Text>
            <Btn kind="ghost" title="✕" onPress={() => Alert.alert('Delete this note?','This removes the saved note from Alice.',[{text:'Cancel',style:'cancel'},{text:'Delete',style:'destructive',onPress:()=>{void run(()=>memory.deleteNote(n.id));}}])} />
          </View>
        ))}
        {m.notes.filter(n=>n.text.toLowerCase().includes(noteSearch.trim().toLowerCase())).length>noteLimit?<Btn kind="ghost" title="Show more notes" onPress={()=>setNoteLimit(v=>v+30)}/>:null}
        {noteSearch.trim()&&!m.notes.some(n=>n.text.toLowerCase().includes(noteSearch.trim().toLowerCase()))?<Text style={S.dim}>No matching notes.</Text>:null}
        {!m.notes.length ? <Text style={S.dim}>Say "take a note…", or take a photo of a flyer or appointment card and Alice files it.</Text> : null}
      </Card>

      </>:null}
      {section==='controls'?<>
      <Card>
        <Toggle label="Personal memory" hint='Save and use facts and conversation context. Automatic learning and proactive review require separate permission.' value={s.memoryEnabled} onChange={(v) => updateSettings(v?{memoryEnabled:true}:{memoryEnabled:false,autoLearn:false,proactiveMemory:false})} />
        <Toggle label="Automatic learning" hint="Optional AI review of subsequent ordinary user statements. Existing facts remain unchanged when disabled." value={s.autoLearn} onChange={v=>{if(!v){void updateSettings({autoLearn:false});return;}if(!s.memoryEnabled||s.privacyMode){Alert.alert('Learning unavailable','Enable personal memory and turn off Privacy mode first.');return;}Alert.alert('Enable automatic learning?','Selected future conversation text and recent learned facts will be sent to the AI provider. Obvious sensitive terms are filtered, but this is not a complete privacy filter. You can edit or delete saved facts.',[{text:'Cancel',style:'cancel'},{text:'Enable',onPress:()=>{void updateSettings({autoLearn:true,learningConsentAt:Date.now()});}}]);}}/>
        <Toggle label="Proactive memory review" hint="Optional AI review of saved facts, notes, meeting summaries, recent conversation and calendar entries for upcoming dates." value={s.proactiveMemory} onChange={v=>{if(!v){void updateSettings({proactiveMemory:false});return;}if(!s.memoryEnabled||s.privacyMode){Alert.alert('Review unavailable','Enable personal memory and turn off Privacy mode first.');return;}Alert.alert('Enable proactive review?','Selected saved information may be sent to the AI provider. Do not enable for protected work or sensitive client records. Suggestions do not create reminders automatically.',[{text:'Cancel',style:'cancel'},{text:'Enable',onPress:()=>{void updateSettings({proactiveMemory:true});}}]);}}/>
      </Card>

      <Card title="Conversation context">
        <Text style={S.dim}>{m.history.length} recent messages stored. Alice selects a bounded amount of relevant facts and conversation context for questions.</Text>
        <Btn kind="ghost" title="Clear conversation" onPress={() => {void run(()=>memory.clearHistory());}} />
      </Card>

      <Btn kind="danger" title="Erase all memory" onPress={() => Alert.alert('Erase everything Alice remembers?', 'Facts, notes and conversation history will be deleted from this iPhone.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Erase', style: 'destructive', onPress: () => {void run(()=>memory.wipeAll());} },
      ])} />
      </>:null}
      <Text style={[S.dim, { color: C.dim }]}>Selected memory may be sent to Alice's server for questions or proactive learning when enabled. Privacy mode blocks new AI requests.</Text>
    </ScrollView>
  );
}
