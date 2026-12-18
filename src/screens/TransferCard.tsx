import React, { useState } from 'react';
import { Alert, Text } from 'react-native';
import { Btn, C, Card, S } from '../ui';
import { saveAliceData, pickAliceData, bringInAliceData, describeSize } from '../transfer';

/** Settings card: move everything from one copy of Alice (e.g. Sideloadly) to another (e.g. TestFlight). */
export function TransferCard() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const fail = (e: unknown) => setMsg(String((e as Error)?.message ?? e).slice(0, 300));

  const save = async () => {
    if (busy) return;
    setBusy(true); setMsg('Packing up your data…');
    try {
      const r = await saveAliceData();
      setMsg(r.shared
        ? `Packed ${r.files} files (${describeSize(r.bytes)}). If you chose Save to Files, open the other copy of Alice and tap Bring in my data.`
        : 'Sharing isn’t available on this device.');
    } catch (e) { fail(e); } finally { setBusy(false); }
  };

  const bringIn = async () => {
    if (busy) return;
    setBusy(true); setMsg(null);
    try {
      const picked = await pickAliceData();
      if (!picked) { setBusy(false); return; }
      const when = picked.createdAt ? new Date(picked.createdAt).toLocaleString() : 'an unknown date';
      Alert.alert(
        'Bring in this data?',
        `${picked.files} files (${describeSize(picked.bytes)}) saved ${when}${picked.fromVersion ? ` from Alice ${picked.fromVersion}` : ''}.\n\nIt replaces what’s in this copy of Alice. What’s here now is kept in a backup folder, not deleted. Alice restarts when it’s done.`,
        [
          { text: 'Cancel', style: 'cancel', onPress: () => setBusy(false) },
          { text: 'Bring it in', onPress: () => {
            setMsg('Bringing in your data…');
            void bringInAliceData(picked.uri)
              .then(r => { if (!r.restarted) setMsg('Done. Close Alice completely and open her again to finish.'); })
              .catch(fail).finally(() => setBusy(false));
          } },
        ],
      );
    } catch (e) { fail(e); setBusy(false); }
  };

  return (
    <Card title="Move my data">
      <Text style={S.dim}>Moving to another copy of Alice, like the TestFlight app? In the old copy tap Save my data and choose Save to Files (or AirDrop). Then in the new copy tap Bring in my data and pick that file. Memories, people, lists, notes, settings, photos and documents all come across. Gmail, Home Assistant and IFTTT need reconnecting afterwards.</Text>
      <Btn icon="share-outline" title="Save my data" disabled={busy} onPress={() => { void save(); }} />
      <Btn kind="ghost" icon="download-outline" title="Bring in my data" disabled={busy} onPress={() => { void bringIn(); }} />
      {msg ? <Text accessibilityLiveRegion="polite" style={[S.dim, { color: C.ink }]}>{msg}</Text> : null}
    </Card>
  );
}
