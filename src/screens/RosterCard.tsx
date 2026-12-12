import { useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { localDate } from '../assignmentCore';
import { roster } from '../roster';
import { rosterEntryText, rosterInput, type RosterEntry, type RosterInput } from '../rosterCore';
import { Btn, Card, Field, Glass, S } from '../ui';

const emptyEntry = (): RosterInput => ({
  kind: 'work', roster: '', date: localDate(new Date()), person: '', role: '', assignment: '',
});
const fields = [
  ['roster', 'Roster name', 'e.g. Front desk or Winter fundraiser'],
  ['date', 'Date (YYYY-MM-DD)', 'YYYY-MM-DD'],
  ['person', 'Person', 'Name'],
  ['role', 'Role', 'e.g. Shift lead'],
  ['assignment', 'Assignment or shift hours (optional)', 'e.g. Check-in desk, 9 AM–1 PM'],
] as const;

export function RosterCard() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [freshness, refresh] = useState(0);
  const [result, setResult] = useState<{ rows: RosterEntry[]; more: boolean }>();
  const [draft, setDraft] = useState<RosterInput>();
  const [editing, setEditing] = useState<RosterEntry>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const pageSize = 12;
  useEffect(() => roster.onChange(() => refresh(value => value + 1)), []);
  useEffect(() => {
    if (!open) return;
    let current = true;
    void roster.list({ query, offset: page * pageSize }, pageSize).then(data => {
      if (current) setResult(data);
    }).catch(() => { if (current) setNotice('Couldn’t load the roster.'); });
    return () => { current = false; };
  }, [query, page, open, freshness]);

  const change = async (work: () => Promise<void>, success: string) => {
    if (busy) return;
    setBusy(true);
    setNotice('');
    try {
      await work();
      setNotice(success);
      setDraft(undefined);
      setEditing(undefined);
      setPage(0);
    } catch (error) { setNotice(error instanceof Error ? error.message : 'The roster could not be updated.'); }
    finally { setBusy(false); }
  };
  const save = () => {
    const entry = draft && rosterInput(draft);
    if (!entry) { setNotice('Enter a valid date, roster name, person and role.'); return; }
    void change(() => roster.save(entry, editing), editing ? 'Entry updated.' : 'Person added to the roster.');
  };
  const remove = (entry: RosterEntry) => Alert.alert('Remove roster entry?', rosterEntryText(entry), [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Remove', style: 'destructive', onPress: () => { void change(() => roster.remove(entry), 'Entry removed.'); } },
  ]);

  return (
    <Card title="Work and event roster">
      <Text style={S.dim}>Keep track of who’s assigned to each shift or event. The roster is stored on this device.</Text>
      <Btn kind={open ? 'ghost' : 'accent'} title={open ? 'Close roster' : 'Open roster'} icon="people-outline"
        disabled={busy} onPress={() => { setOpen(!open); setNotice(''); }} />
      {open ? <>
        {!!notice && <Text style={S.body} accessibilityLiveRegion="polite">{notice}</Text>}
        {draft ? (
          <Glass style={{ padding: 12, gap: 8 }}>
            <Text style={S.h2}>{editing ? 'Edit roster entry' : 'Add a person'}</Text>
            <View style={[S.row, { flexWrap: 'wrap', gap: 8 }]}>
              <Btn title="Work" kind={draft.kind === 'work' ? 'accent' : 'ghost'} onPress={() => setDraft({ ...draft, kind: 'work' })} />
              <Btn title="Event" kind={draft.kind === 'event' ? 'accent' : 'ghost'} onPress={() => setDraft({ ...draft, kind: 'event' })} />
            </View>
            {fields.map(([field, label, placeholder]) => (
              <Field key={field} label={label} value={draft[field]} placeholder={placeholder}
                onChange={value => setDraft(previous => previous && { ...previous, [field]: value })} />
            ))}
            <View style={[S.row, { flexWrap: 'wrap', gap: 8 }]}>
              <Btn title="Save entry" disabled={busy} onPress={save} />
              <Btn title="Cancel" kind="ghost" disabled={busy} onPress={() => { setDraft(undefined); setEditing(undefined); setNotice(''); }} />
            </View>
          </Glass>
        ) : <>
          <Btn title="Add a person" icon="person-add-outline" onPress={() => { setDraft(emptyEntry()); setNotice(''); }} />
          <Field label="Search roster" value={query} onChange={value => { setQuery(value); setPage(0); setResult(undefined); }} placeholder="Roster name, person or role" />
          {result?.rows.map(entry => (
            <Glass key={entry.id} radius={14} style={{ padding: 12, gap: 6 }}>
              <Text style={S.dim}>{entry.date} · {entry.kind === 'work' ? 'Work' : 'Event'} · {entry.roster}</Text>
              <Text style={S.body}>{entry.person} · {entry.role}</Text>
              {entry.assignment ? <Text style={S.dim}>{entry.assignment}</Text> : null}
              <View style={[S.row, { flexWrap: 'wrap', gap: 8 }]}>
                <Btn title="Edit" kind="ghost" disabled={busy} onPress={() => { setEditing(entry); setDraft(entry); setNotice(''); }} />
                <Btn title="Remove" kind="ghost" disabled={busy} onPress={() => remove(entry)} />
              </View>
            </Glass>
          ))}
          {!result ? <Text style={S.dim}>Loading roster…</Text> : !result.rows.length ? <Text style={S.dim}>No matching entries.</Text> : null}
          {page || result?.more ? <View style={[S.row, { gap: 8, flexWrap: 'wrap' }]}>
            <Btn title="Previous" kind="ghost" disabled={!page} onPress={() => { setResult(undefined); setPage(page - 1); }} />
            <Btn title="Next" kind="ghost" disabled={!result?.more} onPress={() => { setResult(undefined); setPage(page + 1); }} />
          </View> : null}
        </>}
      </> : null}
    </Card>
  );
}
