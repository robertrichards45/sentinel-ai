import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, FlatList, Linking, Modal, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Calendar from 'expo-calendar';
import { calendarDate, monthWindow } from '../calendarRange';
import { Btn, C, Glass, Ionicons, S } from '../ui';

type Event = Awaited<ReturnType<typeof Calendar.listEvents>>[number];
type EventRow = { event: Event; calendar: string; writable: boolean };
type CalendarState = 'loading' | 'permission' | 'settings' | 'unavailable' | EventRow[];
const eventKey = (e: Event) => JSON.stringify([e.calendarId, e.id, new Date(e.startDate).getTime()]);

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

function when(event: Event) {
  return new Date(event.startDate).toLocaleString([], event.allDay
    ? { dateStyle: 'medium' } : { dateStyle: 'medium', timeStyle: 'short' }) + (event.allDay ? ' · All day' : '');
}

export function CalendarManager({ close, changed }: { close: () => void; changed: () => void }) {
  const [month, setMonth] = useState(() => monthWindow(new Date()).start);
  const [rows, setRows] = useState<CalendarState>('loading');
  const [jump, setJump] = useState('');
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
          <Btn title="Done" kind="ghost" disabled={busy} onPress={dismiss} />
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
        {selected && (
          <Glass style={{ padding: 12, gap: 8 }}>
            <Text style={S.h2}>{selected.event.title || 'Untitled event'}</Text>
            <Text style={S.dim}>{when(selected.event)} · {selected.calendar}</Text>
            {selected.event.location ? <Text style={S.body}>{selected.event.location}</Text> : null}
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
          <FlatList data={rows} keyExtractor={r => eventKey(r.event)} keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: 8, paddingBottom: 16 }}
            ListEmptyComponent={<Text style={S.dim}>No events this month.</Text>}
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
