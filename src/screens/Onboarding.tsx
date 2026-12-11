/** First launch: "Which glasses do you have?" Alice then uses the right connector and shows only what they support. */
import React, { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GLASSES, GlassesModel } from '../glasses/catalog';
import { updateSettings } from '../settings';
import { Btn, C, F, Glass, S } from '../ui';
import { Orb } from '../Orb';

export function Onboarding({ onDone }: { onDone: () => void }) {
  const [pick, setPick] = useState<GlassesModel | null>(null);
  const [step,setStep]=useState<'welcome'|'device'>('welcome');
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const chosen = GLASSES.find((g) => g.id === pick);
  return (
    <ScrollView style={S.screen} contentContainerStyle={[S.pad, { paddingTop: 40 }]}>
      <Text style={{fontFamily:F.semibold,fontSize:11,letterSpacing:2,color:C.cyan}}>ALICE / GET STARTED · {step==='welcome'?'1':'2'} OF 2</Text>
      {step==='welcome'?<>
        <View style={{alignItems:'center',gap:10}}><Orb size={170}/><Text accessibilityRole="header" style={[S.h1,{textAlign:'center'}]}>Meet Alice.</Text><Text style={[S.body,{textAlign:'center'}]}>A personal assistant for your everyday life.</Text></View>
        {([{icon:'mic-outline',title:'Speak naturally',detail:'Ask questions, make plans and get help by voice or text.'},{icon:'calendar-outline',title:'Stay organized',detail:'Review your day and manage reminders with your approval.'},{icon:'shield-checkmark-outline',title:'Stay in control',detail:'Choose what Alice remembers and manage privacy in Settings.'}] as const).map(item=><Glass key={item.title} style={{padding:16,flexDirection:'row',alignItems:'center',gap:12}}><Ionicons name={item.icon} size={26} color={C.cyan}/><View style={{flex:1,gap:4}}><Text style={S.h2}>{item.title}</Text><Text style={S.dim}>{item.detail}</Text></View></Glass>)}
        <Btn title="Get started" icon="arrow-forward" onPress={()=>setStep('device')}/>
      </>:<>
      <Text accessibilityRole="header" style={S.h1}>Choose your device</Text>
      <Text style={S.dim}>Glasses are optional. Start with your phone or choose your glasses below. Change this later in Settings.</Text>
      <Btn kind="ghost" title="Back" icon="arrow-back" onPress={()=>setStep('welcome')}/>
      {[...GLASSES].sort((a,b)=>Number(b.id==='none')-Number(a.id==='none')).map((g) => {
        const on = pick === g.id;
        return (
          <Pressable key={g.id} onPress={() => setPick(g.id)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={g.name}>
            <Glass style={{ padding: 16, gap: 6, borderColor: on ? C.violet : C.glassBorder, borderWidth: on ? 2 : 1 }}>
              <View style={S.row}>
                <Ionicons name={g.id === 'none' ? 'phone-portrait-outline' : 'glasses-outline'} size={20} color={on ? C.ink : C.sub} />
                <Text style={[S.h2, { flex: 1 }]}>{g.name}</Text>
                {on ? <Ionicons name="checkmark-circle" size={22} color={C.violet} /> : null}
              </View>
              <Text style={S.dim}>{g.examples}</Text>
              {g.comingSoon ? <Text style={[S.dim, { color: C.amber }]}>{g.comingSoon}</Text> : null}
            </Glass>
          </Pressable>
        );
      })}
      {chosen ? (
        <Glass style={{ padding: 16, gap: 6 }}>
          <Text style={S.h2}>Getting started</Text>
          {chosen.setupTips.map((t) => <Text key={t} style={S.body}>• {t}</Text>)}
        </Glass>
      ) : null}
      {error?<Text accessibilityLiveRegion="polite" style={{color:C.red}}>{error}</Text>:null}
      <Btn title={saving?'Saving…':'Continue'} disabled={!pick||saving} onPress={async()=>{if(!pick||saving)return;setSaving(true);setError('');try{await updateSettings({glassesModel:pick});onDone();}catch(e:any){setError(String(e?.message??e));}finally{setSaving(false);}}}/>
      </>}
    </ScrollView>
  );
}
