/** "What Alice can do": shown once after setup, and any time from Settings. */
import React, {useState} from 'react';
import { ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { CAPABILITIES } from '../capabilities';
import { updateSettings } from '../settings';
import { Btn, C, F, Glass, S } from '../ui';

export function Tour({ onDone }: { onDone: () => void }) {
  const [expanded,setExpanded]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const done=async()=>{if(saving)return;setSaving(true);setError('');try{await updateSettings({toured:true});onDone();}catch(e:any){setError(String(e?.message??e));}finally{setSaving(false);}};
  return (
    <ScrollView style={S.screen} contentContainerStyle={[S.pad, { paddingTop: 40, paddingBottom: 140 }]}>
      <Text style={{fontFamily:F.semibold,fontSize:11,letterSpacing:2,color:C.cyan}}>ALICE / DISCOVER</Text>
      <Text accessibilityRole="header" style={S.h1}>Make the most of Alice.</Text>
      <Text style={S.dim}>Say "Hey Alice", press your glasses button, or tap the orb on the Talk tab. Here's what you can ask.</Text>
      <Btn title={saving?'Saving…':'Start using Alice'} disabled={saving} onPress={done}/>
      {error?<Text accessibilityLiveRegion="polite" style={{color:C.red}}>{error}</Text>:null}
      {(expanded?CAPABILITIES:CAPABILITIES.slice(0,4)).map((c) => (
        <Glass key={c.title} style={{ padding: 16, gap: 8 }}>
          <View style={S.row}>
            <Ionicons name={c.icon as any} size={20} color={C.violet} />
            <Text style={[S.h2, { flex: 1 }]}>{c.title}</Text>
          </View>
          {c.say.map((x) => <Text key={x} style={{ fontFamily: F.regular, fontSize: 15, color: C.ink }}>“{x}”</Text>)}
          {c.note ? <Text style={S.dim}>{c.note}</Text> : null}
        </Glass>
      ))}
      {CAPABILITIES.length>4?<Btn kind="ghost" title={expanded?'Show fewer examples':'Explore all capabilities'} onPress={()=>setExpanded(v=>!v)}/>:null}
      <Btn title={saving?'Saving…':'Start using Alice'} disabled={saving} onPress={done}/>
    </ScrollView>
  );
}
