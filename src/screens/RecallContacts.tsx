import React, { useEffect, useState } from 'react';
import { Alert, Modal, ScrollView, Text, TextInput, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { recallRoster } from '../recallRoster';
import { callContact, textContact } from '../comms';
import type { RecallContact } from '../recallRosterCore';
import { Btn, C, Card, F, Glass, Pill, S, Title } from '../ui';

export function RecallContactsModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const [contacts, setContacts] = useState<RecallContact[]>([]);
  const [query, setQuery] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const reload = async () => {
    setContacts(await recallRoster.list());
  };

  useEffect(() => {
    if (visible) void reload();
  }, [visible]);

  const importRoster = async (mode: 'merge' | 'replace') => {
    try {
      const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (res.canceled || !res.assets?.[0]) return;
      const summary = await recallRoster.importFromTempFile(res.assets[0].uri, mode);
      setMsg(`Imported ${summary.total} contact(s) (+${summary.added} new, ${summary.updated} updated, ${summary.droppedSensitiveFields} restricted fields discarded).`);
      await reload();
    } catch (e) {
      setMsg(String((e as Error)?.message ?? e));
    }
  };

  const filtered = contacts
    .filter((c) => !query.trim() || c.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[S.screen, { paddingTop: 52, paddingHorizontal: 16, gap: 12 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Title sub="Independent Recall Directory (Names & Phones Only)">Alice Contacts</Title>
          <Btn kind="ghost" icon="close" title="Close" onPress={onClose} />
        </View>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <Btn icon="cloud-upload-outline" title="Import (Merge)" onPress={() => { void importRoster('merge'); }} />
          <Btn kind="ghost" icon="swap-horizontal-outline" title="Import (Replace)" onPress={() => { void importRoster('replace'); }} />
          <Btn kind="ghost" icon="trash-outline" title="Clear All" onPress={() => {
            Alert.alert('Clear Alice Contacts?', 'This removes all imported recall roster entries from Alice.', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Clear', style: 'destructive', onPress: () => { void recallRoster.clearAll().then(reload); } },
            ]);
          }} />
        </View>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search Alice Contacts…"
          placeholderTextColor={C.sub}
          style={{ color: C.ink, backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 }}
        />
        {msg ? <Text style={[S.dim, { color: C.mint }]}>{msg}</Text> : null}
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 8, paddingBottom: 32 }}>
          {filtered.map((c) => (
            <Glass key={c.id} radius={16} style={{ padding: 12, gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ color: C.ink, fontFamily: F.semibold }}>{c.name}</Text>
                <Pill dot text={`${c.phones.length} #`} color={C.cyan} />
              </View>
              <Text style={S.dim}>{c.phones.join(' · ')}</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Btn kind="ghost" icon="call-outline" title="Call" onPress={() => { void callContact(c.name).then(setMsg); }} />
                <Btn kind="ghost" icon="chatbubble-outline" title="Text" onPress={() => { void textContact(c.name, '').then(setMsg); }} />
                <Btn kind="ghost" icon="trash-outline" title="Remove" onPress={() => { void recallRoster.removeByName(c.name).then(reload); }} />
              </View>
            </Glass>
          ))}
          {!filtered.length ? <Card><Text style={S.dim}>No recall contacts imported yet.</Text></Card> : null}
        </ScrollView>
      </View>
    </Modal>
  );
}
