import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { calendarDate } from '../calendarRange';
import { roster } from '../roster';
import { REGULAR_SHIFT, shiftNames } from '../rosterCore';
import { Btn, Card, Field, S } from '../ui';

export function NamesCard() {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState(REGULAR_SHIFT);
  const [date, setDate] = useState('');
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const selection = () => {
    const name = label.trim(), day = date.trim() || undefined;
    if (!name || name.length > 120 || (day && !calendarDate(day))) throw Error('Enter a list name and, if you want one, a date in YYYY-MM-DD format.');
    return { name, day };
  };
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setNotice('');
    try { await work(); }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Couldn’t open the list.'); }
    finally { setBusy(false); }
  };
  const show = () => void run(async () => {
    const { name, day } = selection();
    const saved = await roster.loadNames(name, day);
    setDraft(saved?.names.join(', ') ?? '');
    setNotice(saved ? `${saved.names.length} names in ${name}.` : 'There are no names on this list yet.');
  });
  const save = () => void run(async () => {
    const { name, day } = selection();
    const names = shiftNames(draft.split(/[,;\n]/).map(value => value.trim()).filter(Boolean));
    if (!names) throw Error('Enter one to 50 names, separated by commas.');
    const saved = await roster.loadNames(name, day);
    if (saved) {
      const approved = await new Promise<boolean>(resolve => Alert.alert(
        'Replace the names on this list?', [name, day, names.join(', ')].filter(Boolean).join('\n'),
        [{text:'Cancel', style:'cancel', onPress:() => resolve(false)}, {text:'Save', onPress:() => resolve(true)}],
        {cancelable:true, onDismiss:() => resolve(false)},
      ));
      if (!approved) return;
    }
    await roster.saveNames(name, names, day, saved?.stamp ?? null);
    setDraft(names.join(', '));
    setNotice(`Saved ${names.length} names.`);
  });
  return (
    <Card title="Names lists">
      <Text style={S.dim}>Save who’s on your shift, who RSVP’d, or any group of people.</Text>
      <Btn title={open ? 'Close names lists' : 'Open names lists'} kind={open ? 'ghost' : 'accent'} icon="people-outline"
        disabled={busy} onPress={() => setOpen(!open)} />
      {open ? <>
        <Field label="List name" value={label} onChange={value => { setLabel(value); setDraft(''); setNotice(''); }} placeholder="My shift or Summer party RSVPs" />
        <Field label="Date (optional)" value={date} onChange={value => { setDate(value); setDraft(''); setNotice(''); }} placeholder="YYYY-MM-DD" />
        <Field label="Names" value={draft} onChange={setDraft} placeholder="Alex, Jordan, Casey" />
        <View style={[S.row, { flexWrap:'wrap', gap:8 }]}>
          <Btn title="Show names" kind="ghost" disabled={busy} onPress={show} />
          <Btn title="Save names" disabled={busy || !draft.trim()} onPress={save} />
        </View>
        {!!notice && <Text style={S.body} accessibilityLiveRegion="polite">{notice}</Text>}
      </> : null}
    </Card>
  );
}
