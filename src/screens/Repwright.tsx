import React, { useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import { writeAsStringAsync } from 'expo-file-system/legacy';
import { openApp } from '../apps';
import { parseRepwright, TRAINING_DAYS, isOlderExport, repwrightSchedule, type RepwrightSummary } from '../repwrightCore';
import { Btn, Card, S } from '../ui';

const saved = () => new File(Paths.document, 'repwright-summary.json');

export function Repwright() {
  const [summary, setSummary] = useState<RepwrightSummary | null>(null);
  const [status, setStatus] = useState('');
  const [showPlan, setShowPlan] = useState(false);
  const [busy, setBusy] = useState(true);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const file = saved();
        if (file.exists) {
          const { summary: data } = parseRepwright(await file.text());
          if (mounted) setSummary(data);
        }
      } catch {
        if (mounted) setStatus('Could not read the saved summary. Import the export again.');
      } finally {
        if (mounted) setBusy(false);
      }
    })();
    return () => { mounted = false; };
  }, []);

  const importTraining = async () => {
    setBusy(true);
    setStatus('');
    let picked: File | undefined;
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      if (result.canceled) return;
      const asset = result.assets[0];
      picked = new File(asset.uri);
      if (!asset.name.toLowerCase().endsWith('.json')) {
        setStatus('Choose the .json file exported by BeyondRep.');
        return;
      }
      if (picked.size > 20 * 1024 * 1024) {
        setStatus('This file is too large. Choose Export for Alice in BeyondRep for a smaller file.');
        return;
      }
      let data: ReturnType<typeof parseRepwright>;
      try { data = parseRepwright(await picked.text()); }
      catch { setStatus('Choose a BeyondRep training export or a version 1 legacy RepWright backup.'); return; }
      if (summary && isOlderExport(data.summary,summary)) { setStatus('An older export cannot overwrite your newer training summary.'); return; }
      if (summary && JSON.stringify(data.summary)===JSON.stringify(summary)) { setStatus('This training summary is already imported.'); return; }
      await writeAsStringAsync(saved().uri, JSON.stringify(data.training));
      setSummary(data.summary);
      setShowPlan(false);
      setStatus('Training summary imported.');
    } catch {
      setStatus('Could not import the file. Try selecting it again from Files.');
    } finally {
      try { if (picked?.exists) picked.delete(); } catch {}
      setBusy(false);
    }
  };

  const clear = () => {
    try {
      const file = saved();
      if (file.exists) file.delete();
      setSummary(null);
      setShowPlan(false);
      setStatus('Training summary cleared.');
    } catch { setStatus('Could not clear the training summary.'); }
  };

  const schedule=summary?repwrightSchedule(summary):null;
  return (
    <Card title="BeyondRep">
      <Text style={S.dim}>Import a training export or backup from Files. Alice keeps a training summary on this device.</Text>
      {summary && <View style={{ gap: 5 }}>
        <Text style={S.dim}>Exported {new Date(summary.exported).toLocaleString()} · imported, not live sync</Text>
        {schedule?.today.length?<Text style={S.body}>Scheduled today: {schedule.today.join(', ')}</Text>:null}
        {schedule?.next?<Text style={S.dim}>Next: {schedule.next.names.join(', ')} · {schedule.next.date}</Text>:null}
        <Text style={S.body}>{summary.program
          ? [summary.program.name, summary.program.weeksTotal ? `${summary.program.weeksTotal} weeks` : '', summary.startDate ? `starts ${summary.startDate}` : ''].filter(Boolean).join(' · ')
          : 'No active training program in this export.'}</Text>
        {!!summary.program?.blocks.length && <View style={S.row}>
          <Btn kind="ghost" title={showPlan ? 'Hide schedule' : 'Show schedule'} onPress={() => setShowPlan(!showPlan)} />
        </View>}
        {showPlan && summary.program?.blocks.map((block, i) => <View key={i}>
          <Text style={S.body}>{block.name}{block.weeks.length ? ` · Weeks ${block.weeks.join(', ')}` : ''}</Text>
          {block.days.map((day, j) => <Text style={S.dim} key={j}>{TRAINING_DAYS[day.dow]} · {day.name}</Text>)}
        </View>)}
        <Text style={S.body}>{summary.sessionCount} logged {summary.sessionCount === 1 ? 'workout' : 'workouts'}</Text>
        {summary.latest && <Text style={S.dim}>
          Latest: {summary.latest.name} · {new Date(summary.latest.start).toLocaleDateString()}
          {summary.latest.setCount !== null ? ` · ${summary.latest.setCount} working sets` : ''}
        </Text>}
      </View>}
      <View style={S.row}>
        <Btn kind="ghost" title="Import training file" onPress={importTraining} disabled={busy} />
        {Platform.OS === 'ios' && <Btn kind="ghost" title="Open BeyondRep" onPress={async () => { setStatus(await openApp('BeyondRep')); }} />}
        {Platform.OS === 'ios' && <Btn kind="ghost" title="Open Coach check-in" onPress={async()=>setStatus(await openApp('BeyondRep Coach'))}/>}
        {summary && <Btn kind="ghost" title="Clear summary" onPress={clear} disabled={busy} />}
      </View>
      {!!status && <Text style={S.dim} accessibilityLiveRegion="polite">{status}</Text>}
    </Card>
  );
}
