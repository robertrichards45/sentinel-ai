import React, { useState } from 'react';
import { Modal, ScrollView, Text, TextInput, View } from 'react-native';
import { readJsonStrict, writeJson } from '../storage';
import { emptyDirectory, setDirectoryAddress, type CommunicationDirectory } from '../commsDirectoryCore';
import { classifyRoutine, IPHONE_CAPABILITY_REGISTRY, type AutomationRoutine } from '../iphoneControlCore';
import { Btn, C, Card, F, Glass, Pill, S, Title } from '../ui';

export function CommsAndAutomationsModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [dir, setDir] = useState<CommunicationDirectory>(emptyDirectory());
  const [personalDraft, setPersonalDraft] = useState('');
  const [workDraft, setWorkDraft] = useState('');
  const [routines, setRoutines] = useState<AutomationRoutine[]>([
    {
      id: 'rt-night-shift',
      name: 'Night Shift Mode',
      triggerPhrase: 'Start night shift routine',
      enabled: true,
      steps: [{ capabilityId: 'focus_mode', params: { name: 'Work' } }, { capabilityId: 'brightness', params: { level: 0.3 } }],
      createdAt: 1,
      updatedAt: 1,
    },
  ]);
  const [msg, setMsg] = useState<string | null>(null);

  React.useEffect(() => {
    if (!visible) return;
    void readJsonStrict<CommunicationDirectory>('comms-dir-v1.json', emptyDirectory()).then(setDir).catch(() => {});
    void readJsonStrict<AutomationRoutine[]>('iphone-routines-v1.json', routines).then((r) => { if (Array.isArray(r) && r.length) setRoutines(r); }).catch(() => {});
  }, [visible]);

  const saveEmail = (kind: 'personal' | 'work', value: string) => {
    try {
      const next = setDirectoryAddress(dir, kind, value);
      setDir(next);
      void writeJson('comms-dir-v1.json', next).catch(() => {});
      setMsg(`Saved ${kind} email destination.`);
    } catch (e) {
      setMsg(String((e as Error)?.message ?? e));
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[S.screen, { paddingTop: 52, paddingHorizontal: 16, gap: 12 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Title sub="Email Aliases & iPhone Device Automations">Comms & Automations</Title>
          <Btn kind="ghost" icon="close" title="Close" onPress={onClose} />
        </View>
        {msg ? <Text style={[S.dim, { color: C.amber }]}>{msg}</Text> : null}
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: 32 }}>
          <Card title="Personal Communication Directory">
            <Text style={S.dim}>Configured privately on this device. Official documents will not auto-route to personal email.</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
              <TextInput value={workDraft} onChangeText={setWorkDraft} placeholder={dir.workEmail || 'Work email…'} placeholderTextColor={C.sub}
                style={{ flex: 1, color: C.ink, backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 }} />
              <Btn title="Save Work" onPress={() => saveEmail('work', workDraft)} />
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
              <TextInput value={personalDraft} onChangeText={setPersonalDraft} placeholder={dir.personalEmail || 'Personal email…'} placeholderTextColor={C.sub}
                style={{ flex: 1, color: C.ink, backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 }} />
              <Btn kind="ghost" title="Save Personal" onPress={() => saveEmail('personal', personalDraft)} />
            </View>
          </Card>

          <Card title="iPhone Automation Routines">
            {routines.map((rt) => {
              const info = classifyRoutine(rt);
              return (
                <Glass key={rt.id} radius={14} style={{ padding: 12, gap: 6, marginTop: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ color: C.ink, fontFamily: F.semibold }}>{rt.name}</Text>
                    <Pill dot text={info.executableDirectly ? 'Direct API' : 'Shortcut Handoff'} color={info.executableDirectly ? C.mint : C.amber} />
                  </View>
                  <Text style={S.dim}>{info.summary}</Text>
                  <Btn kind="ghost" title={rt.enabled ? 'Disable' : 'Enable'} onPress={() => {
                    const next = routines.map((x) => (x.id === rt.id ? { ...x, enabled: !x.enabled } : x));
                    setRoutines(next);
                    void writeJson('iphone-routines-v1.json', next).catch(() => {});
                  }} />
                </Glass>
              );
            })}
          </Card>

          <Card title="iOS Capability Registry">
            {IPHONE_CAPABILITY_REGISTRY.map((cap) => (
              <View key={cap.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 }}>
                <Text style={{ color: C.ink, flex: 1 }}>{cap.label}</Text>
                <Pill dot text={cap.mechanism.replace('_', ' ')} color={cap.mechanism === 'direct_api' ? C.mint : cap.mechanism === 'unsupported' ? C.red : C.amber} />
              </View>
            ))}
          </Card>
        </ScrollView>
      </View>
    </Modal>
  );
}
