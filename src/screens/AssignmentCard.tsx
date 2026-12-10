import React,{useEffect,useState} from 'react';
import {Alert,Pressable,Text,TextInput,View} from 'react-native';
import {assignments} from '../assignments';
import {Assignment,AssignmentStatus,assignmentSummary,localDate,sortAssignments,dependencyProblems,assignmentPriorities} from '../assignmentCore';
import {Btn,Card,C,F,S} from '../ui';
export function AssignmentCard(){
  const [items,setItems]=useState<Assignment[]>([]),[loaded,setLoaded]=useState(false),[title,setTitle]=useState(''),[due,setDue]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[expanded,setExpanded]=useState(false);
  useEffect(()=>{
    let alive=true;const unsubscribe=assignments.on(v=>{if(alive){setItems(v);setLoaded(true);}});
    assignments.list().then(v=>{if(alive){setItems(v);setLoaded(true);}}).catch(e=>{if(alive)setError(String(e?.message??e));});
    return()=>{alive=false;unsubscribe();};
  },[]);
  const summary=assignmentSummary(items),today=localDate(new Date()),visible=expanded?sortAssignments(items):summary.open.slice(0,3);
  const act=async(fn:()=>Promise<unknown>)=>{
    if(busy)return;setBusy(true);setError('');try{await fn();}catch(e:any){setError(String(e?.message??e));}finally{setBusy(false);}
  };
  const add=()=>act(async()=>{await assignments.create({title,...(due.trim()?{due:due.trim()}:{})});setTitle('');setDue('');});
  const update=(id:string,status:AssignmentStatus)=>act(()=>assignments.update(id,{status}));
  return <Card title="Assignments">
    <Text style={S.dim}>{loaded?summary.open.length+' active · '+summary.waiting+' waiting · '+summary.overdue+' overdue · '+summary.blocked+' blocked':'Loading local assignments…'}</Text>
    {loaded&&!summary.open.length?<Text style={S.dim}>Track follow-ups and ongoing responsibilities here. Tracking does not perform external actions.</Text>:null}
    {visible.map(x=><View key={x.id} style={{gap:5,paddingVertical:8}}>
      <Text style={{fontFamily:F.semibold,color:C.ink,fontSize:15}}>{x.title}</Text>
      <Text style={{fontFamily:F.regular,color:x.due&&x.due<today&&x.status!=='done'?C.red:C.sub,fontSize:13}}>{x.status==='done'?'Completed':x.status==='waiting'?'Waiting':'Open'}{x.due?' · Due '+x.due:''}{' · '+(x.priority??'normal')+' priority'}</Text>
      {x.nextStep?<Text style={S.dim}>Next: {x.nextStep}</Text>:null}
      {dependencyProblems(items,x).length?<Text style={{color:C.red}}>Blocked by: {dependencyProblems(items,x).join(', ')}</Text>:null}
      {x.dependencyIds?.length?<Text style={S.dim}>Prerequisites: {x.dependencyIds.map(id=>items.find(a=>a.id===id)?.title??'Missing').join(', ')}</Text>:null}
      <Btn kind="ghost" title="Change priority" disabled={busy} onPress={()=>{void act(()=>assignments.update(x.id,{priority:assignmentPriorities[(assignmentPriorities.indexOf(x.priority??'normal')+1)%3]}));}}/>
      <View style={{flexDirection:'row',gap:8}}>
        {x.status==='done'?<><Btn kind="ghost" title="Reopen" disabled={busy} onPress={()=>{void update(x.id,'open');}}/><Btn kind="ghost" title="Remove" disabled={busy} onPress={()=>Alert.alert('Remove completed assignment?',x.title,[{text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:()=>{void act(()=>assignments.removeCompleted(x.id));}}])}/></>:<>
          <Btn kind="ghost" title={x.status==='waiting'?'Resume':'Waiting'} disabled={busy} onPress={()=>{void update(x.id,x.status==='waiting'?'open':'waiting');}}/>
          <Btn kind="ghost" title="Complete" disabled={busy||dependencyProblems(items,x).length>0} onPress={()=>{void update(x.id,'done');}}/>
        </>}
      </View>
    </View>)}
    {items.length>3||summary.done>0?<Pressable accessibilityRole="button" onPress={()=>setExpanded(!expanded)}><Text style={{color:C.violet,fontFamily:F.medium}}>{expanded?'Show active summary':'Show all ('+items.length+')'}</Text></Pressable>:null}
    {error?<Text style={{color:C.red,fontFamily:F.regular}}>{error}</Text>:null}
    <TextInput value={title} onChangeText={setTitle} placeholder="New assignment" placeholderTextColor={C.faint} accessibilityLabel="Assignment title" maxLength={160} style={{color:C.ink,fontFamily:F.regular,padding:10,borderWidth:1,borderColor:C.faint,borderRadius:12}}/>
    <TextInput value={due} onChangeText={setDue} placeholder="Due date (optional YYYY-MM-DD)" placeholderTextColor={C.faint} accessibilityLabel="Assignment due date" maxLength={10} style={{color:C.ink,fontFamily:F.regular,padding:10,borderWidth:1,borderColor:C.faint,borderRadius:12}}/>
    <Btn title="Track assignment" disabled={busy||!loaded||!title.trim()} onPress={()=>{void add();}}/>
  </Card>;
}
