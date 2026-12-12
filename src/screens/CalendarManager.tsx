import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Linking, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Calendar from 'expo-calendar';
import { calendarDate, monthWindow } from '../calendarRange';
import { calendarEventKey as eventKey, calendarSearchScore } from '../calendarEventCore';
import { eventWhen as when } from '../calendarEvents';
import { Btn, C, Glass, Ionicons, S } from '../ui';

type Event = Awaited<ReturnType<typeof Calendar.listEvents>>[number];
type EventRow = { event: Event; calendar: string; writable: boolean };
type CalendarState = 'loading' | 'permission' | 'settings' | 'unavailable' | EventRow[];

async function monthEvents(month: Date): Promise<CalendarState> {
  try {
    const access = await Calendar.getCalendarPermissions();
    if (!access.granted) return access.canAskAgain ? 'permission' : 'settings';
    const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
    if (!calendars.length) return [];
    const byId = new Map(calendars.map(calendar => [calendar.id, calendar]));
    const { start, end } = monthWindow(month);
    const events = await Calendar.listEvents(calendars, start, end);
    return [...new Map(events.filter(event => new Date(event.startDate) < end)
      .map(event => [eventKey(event), event])).values()]
      .sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime())
      .map(event => ({
        event,
        calendar: byId.get(event.calendarId)?.title || 'Calendar',
        writable: byId.get(event.calendarId)?.allowsModifications === true,
      }));
  } catch { return 'unavailable'; }
}

export function CalendarManager({ close, changed }: { close: () => void; changed: () => void }) {
  const [month, setMonth] = useState(() => monthWindow(new Date()).start);
  const [rows, setRows] = useState<CalendarState>('loading');
  const [jump, setJump] = useState('');
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const [selected, setSelected] = useState<EventRow>();
  const [busy, setBusy] = useState(false);
  const action = useRef(false);
  const requests = useRef({ latest: 0 });
  const load = useCallback(async () => {
    const id = ++requests.current.latest;
    const result = await monthEvents(month);
    if (id === requests.current.latest) setRows(result);
  }, [month]);
  useEffect(() => {
    const pending = requests.current;
    void load();
    return () => { pending.latest++; };
  }, [load]);
  const filtered = Array.isArray(rows) ? rows.filter(row => !search.trim() ||
    calendarSearchScore(search, row.event.title || '', row.event.location, row.calendar, row.event.notes) > 0) : [];
  const showMonth = (value: Date) => {
    if (action.current) return;
    setSelected(undefined);
    setNotice('');
    if (value.getTime() === month.getTime()) return;
    requests.current.latest++;
    setRows('loading');
    setMonth(value);
  };

  const modify = async (row: EventRow, remove: boolean) => {
    if (action.current || !row.writable) return;
    action.current = true;
    setBusy(true);
    setNotice('');
    try {
      const fresh = await monthEvents(month);
      const match = Array.isArray(fresh) && fresh.find(r => eventKey(r.event) === eventKey(row.event));
      if (!match || !match.writable || match.event.title !== row.event.title ||
          new Date(match.event.endDate).getTime() !== new Date(row.event.endDate).getTime()) {
        setNotice('This event changed or is no longer editable. Select it again from the refreshed list.');
      } else if (remove) {
        await match.event.delete();
        setNotice('Event removed.');
      } else {
        await match.event.editInCalendar();
      }
    } catch {
      setNotice(remove ? 'Couldn’t remove the event. Check calendar access and try again.' : 'Couldn’t open the calendar editor.');
    } finally {
      setSelected(undefined);
      await load();
      changed();
      action.current = false;
      setBusy(false);
    }
  };

  const remove = (row: EventRow) => Alert.alert(
    'Remove this calendar event?',
    `${row.event.title || 'Untitled event'}\n${when(row.event)}\n${row.calendar}\nOnly this occurrence will be removed.`,
    [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove event', style: 'destructive', onPress: () => { void modify(row, true); } }],
  );
  const dismiss = () => { if (!action.current) close(); };
  const add = async () => {
    if (action.current) return;
    action.current = true;
    setBusy(true);
    setNotice('');
    try {
      const calendars = await Calendar.getCalendars(Calendar.EntityTypes.EVENT);
      let preferred: (typeof calendars)[number] | undefined;
      try { preferred = Calendar.getDefaultCalendarSync(); } catch {}
      const writable = calendars.find(c => c.allowsModifications && c.id === preferred?.id) ?? calendars.find(c => c.allowsModifications);
      if (!writable) { setNotice('No writable calendar is available on this phone.'); return; }
      const now = new Date();
      const date = now.getMonth() === month.getMonth() && now.getFullYear() === month.getFullYear() ? now : month;
      const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), date === now ? now.getHours() + 1 : 9);
      const result = await writable.addEventWithForm({ startDate: start, endDate: new Date(start.getTime() + 3600000) });
      if (result.action === 'saved') setNotice('Event added.');
      await load();
      changed();
    } catch { setNotice('Couldn’t open the calendar form. Check calendar access and try again.'); }
    finally { action.current = false; setBusy(false); }
  };
  const jumpToMonth = () => {
    const date = calendarDate(`${jump.trim()}-01`);
    if (!date) { setNotice('Enter a month in YYYY-MM format.'); return; }
    showMonth(date);
    setJump('');
  };

  return (
    <Modal animationType="slide" onRequestClose={dismiss}>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#090916', paddingHorizontal: 16, paddingTop: 8, gap: 12 }}>
        <View style={[S.row, { justifyContent: 'space-between' }]}>
          <Text style={S.h2} accessibilityRole="header">Calendar</Text>
          <View style={[S.row, { gap: 5 }]}>
            <Btn title="New event" icon="add" disabled={busy || !Array.isArray(rows)} onPress={() => { void add(); }} />
            <Btn title="Done" kind="ghost" disabled={busy} onPress={dismiss} />
          </View>
        </View>
        <View style={[S.row, { justifyContent: 'space-between' }]}>
          <Pressable disabled={busy} accessibilityRole="button" accessibilityLabel="Previous month" hitSlop={4} style={{ padding: 12 }}
            onPress={() => showMonth(monthWindow(month, -1).start)}><Ionicons name="chevron-back" size={22} color={C.ink} /></Pressable>
          <Text style={S.h2}>{month.toLocaleDateString([], { month: 'long', year: 'numeric' })}</Text>
          <Pressable disabled={busy} accessibilityRole="button" accessibilityLabel="Next month" hitSlop={4} style={{ padding: 12 }}
            onPress={() => showMonth(monthWindow(month, 1).start)}><Ionicons name="chevron-forward" size={22} color={C.ink} /></Pressable>
        </View>
        <View style={[S.row, { flexWrap: 'wrap', gap: 6 }]}>
          <TextInput accessibilityLabel="Jump to month, YYYY-MM" value={jump} onChangeText={setJump} onSubmitEditing={jumpToMonth}
            editable={!busy} placeholder="YYYY-MM" placeholderTextColor={C.sub} autoCorrect={false} maxLength={7}
            style={[S.body, { flex: 1, minWidth: 90, padding: 10, borderColor: C.line, borderWidth: 1, borderRadius: 12 }]} />
          <Btn title="Go" kind="ghost" disabled={busy || !jump.trim()} onPress={jumpToMonth} />
          <Btn title="This month" kind="ghost" disabled={busy} onPress={() => showMonth(monthWindow(new Date()).start)} />
        </View>
        {!!notice && <Text style={S.dim} accessibilityLiveRegion="polite">{notice}</Text>}
        {Array.isArray(rows) && <TextInput accessibilityLabel="Search events in this month" placeholder="Search this month" placeholderTextColor={C.sub}
          value={search} onChangeText={value => { setSelected(undefined); setSearch(value); }} editable={!busy}
          style={[S.body, { padding: 10, borderWidth: 1, borderColor: C.line, borderRadius: 12 }]} />}
        {selected && (
          <Glass style={{ padding: 12, gap: 8 }}>
            <Text style={S.h2}>{selected.event.title || 'Untitled event'}</Text>
            <Text style={S.dim}>{when(selected.event)} · {selected.calendar}</Text>
            {selected.event.location ? <Text style={S.body}>{selected.event.location}</Text> : null}
            {selected.event.notes ? <Text style={S.body} numberOfLines={4}>{selected.event.notes}</Text> : null}
            {selected.writable ? (
              <View style={[S.row, { flexWrap: 'wrap', gap: 8 }]}>
                <Btn title="Edit event" icon="create-outline" disabled={busy} onPress={() => { void modify(selected, false); }} />
                <Btn title="Remove event" kind="ghost" icon="trash-outline" disabled={busy} onPress={() => remove(selected)} />
              </View>
            ) : <Text style={S.dim}>This calendar is read-only.</Text>}
            <Btn title="Close event" kind="ghost" disabled={busy} onPress={() => setSelected(undefined)} />
          </Glass>
        )}
        {Array.isArray(rows) ? (
          <FlatList data={filtered} keyExtractor={r => eventKey(r.event)} keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: 8, paddingBottom: 16 }}
            ListEmptyComponent={<Text style={S.dim}>{search.trim() ? 'No matching events this month.' : 'No events this month.'}</Text>}
            renderItem={({ item }) => (
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setNotice(''); setSelected(item); }}>
                <Glass radius={14} style={{ padding: 12, gap: 4 }}>
                  <Text style={S.dim}>{when(item.event)} · {item.calendar}</Text>
                  <Text style={S.body}>{item.event.title || 'Untitled event'}</Text>
                </Glass>
              </Pressable>
            )} />
        ) : rows === 'permission' || rows === 'settings' ? (
          <>
            <Text style={S.dim}>Give Alice Full Access to see events from the calendars on this iPhone.</Text>
            <Btn title={rows === 'permission' ? 'Allow calendar access' : 'Open phone settings'} onPress={() => {
              if (rows === 'permission') void Calendar.requestCalendarPermissions().catch(() => null).then(load).then(changed);
              else void Linking.openSettings().catch(() => {});
            }} />
            <Btn title="Refresh" kind="ghost" onPress={() => { void load(); changed(); }} />
          </>
        ) : rows === 'unavailable' ? (
          <>
            <Text style={S.dim}>Couldn’t read your calendars. Check that Alice has Full Access in iPhone Settings.</Text>
            <Btn title="Open phone settings" onPress={() => { void Linking.openSettings().catch(() => {}); }} />
            <Btn title="Try again" kind="ghost" onPress={() => { void load(); }} />
          </>
        ) : <Text style={S.dim}>Loading calendar…</Text>}
      </SafeAreaView>
    </Modal>
  );
}
