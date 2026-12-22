/** "Finish setting up": one card on Home listing anything that silently stops a feature (a permission, Gmail,
 *  PC Alice), each fixed with one tap. Hidden once everything is ready, except a small PC connection line. */
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Calendar from 'expo-calendar';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';
import { C, F, S } from '../ui';
import { gmailConfigured, gmailConnected, connectGmail } from '../gmail';
import { desktopOnline } from '../desktop';

type Item = { key: string; ok: boolean; label: string; why: string; fix: () => Promise<unknown> };
type Perm = { granted: boolean; canAskAgain?: boolean };
const ask = (get: () => Promise<Perm>) => async () => { const p = await get(); if (!p.granted && p.canAskAgain === false) await Linking.openSettings(); };

export function SetupCheck() {
  const [items, setItems] = useState<Item[]>([]);
  const [pc, setPc] = useState<boolean | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  const check = useCallback(async () => {
    const safe = async <T,>(f: () => Promise<T>, d: T) => { try { return await f(); } catch { return d; } };
    const [mic, notif, cal, rem, loc, gmail, online] = await Promise.all([
      safe(getRecordingPermissionsAsync, { granted: false } as Perm), safe(Notifications.getPermissionsAsync, { granted: false } as Perm),
      safe(Calendar.getCalendarPermissions, { granted: false } as Perm), safe(Calendar.getRemindersPermissions, { granted: false } as Perm),
      safe(Location.getForegroundPermissionsAsync, { granted: false } as Perm), safe(gmailConnected, false), safe(desktopOnline, false),
    ]);
    setPc(online);
    setItems([
      { key: 'mic', ok: mic.granted, label: 'Microphone', why: 'to hear you', fix: ask(requestRecordingPermissionsAsync) },
      { key: 'notif', ok: notif.granted, label: 'Notifications', why: 'for heads-ups and reminders', fix: ask(Notifications.requestPermissionsAsync) },
      { key: 'cal', ok: cal.granted, label: 'Calendar', why: 'for your schedule', fix: ask(Calendar.requestCalendarPermissions) },
      { key: 'rem', ok: rem.granted, label: 'Reminders', why: 'to add and read reminders', fix: ask(Calendar.requestRemindersPermissions) },
      { key: 'loc', ok: loc.granted, label: 'Location', why: 'for weather and leave-by alerts', fix: ask(Location.requestForegroundPermissionsAsync) },
      ...(gmailConfigured() ? [{ key: 'gmail', ok: gmail, label: 'Gmail', why: 'for your email rundown', fix: connectGmail }] : []),
    ]);
  }, []);

  useEffect(() => { void check(); const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void check(); }); return () => sub.remove(); }, [check]);

  const left = items.filter((i) => !i.ok);
  const pcLine = (
    <View style={[S.row, { gap: 6 }]} accessibilityLabel={pc ? 'PC Alice is online' : 'PC Alice is offline'}>
      <Ionicons name="desktop-outline" size={14} color={pc ? C.mint : C.sub} />
      <Text style={[S.dim, { fontSize: 12 }]}>{pc === null ? 'Checking PC Alice…' : pc ? 'PC Alice: online' : 'PC Alice: offline (open Alice on your PC)'}</Text>
    </View>
  );
  if (!left.length) return <View style={{ paddingHorizontal: 4, paddingVertical: 2 }}>{pcLine}</View>;
  return (
    <View style={[S.card, { gap: 10 }]}>
      <Text accessibilityRole="header" style={S.h2}>Finish setting up ({left.length} left)</Text>
      {left.map((i) => (
        <Pressable key={i.key} accessibilityRole="button" accessibilityLabel={`Turn on ${i.label}, ${i.why}`} disabled={!!busy}
          onPress={async () => { setBusy(i.key); setMsg(''); try { const r = await i.fix(); if (typeof r === 'string') setMsg(r); } catch (e: any) { setMsg(String(e?.message ?? e).slice(0, 140)); } finally { setBusy(''); void check(); } }}
          style={[S.row, { gap: 10 }]}>
          <Ionicons name="alert-circle-outline" size={20} color={C.amber} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: F.semibold, color: C.ink }}>{i.label}</Text>
            <Text style={S.dim}>Needed {i.why}</Text>
          </View>
          <Text style={{ color: C.lavender, fontFamily: F.semibold }}>{busy === i.key ? '…' : 'Turn on'}</Text>
        </Pressable>
      ))}
      {msg ? <Text style={S.dim}>{msg}</Text> : null}
      {pcLine}
    </View>
  );
}
