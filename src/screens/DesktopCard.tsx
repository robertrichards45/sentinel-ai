import React, { useEffect, useState } from 'react';
import { Share, Text, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { Btn, C, Card, F, Pill, S } from '../ui';
import { desktopClaim, desktopOnline, desktopPageUrl } from '../desktop';
import { desktopSetupLink } from '../ai';

/** Settings card: pair a computer with Alice so she can be thrown onto its screen. */
export function DesktopCard() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  const [setup, setSetup] = useState<string | null>(null);
  const makeLink = async () => {
    setMsg(null);
    try { setSetup(await desktopSetupLink()); } catch (e) { setMsg(String((e as Error)?.message ?? e).slice(0, 200)); }
  };
  const url = desktopPageUrl();
  const refresh = () => { void desktopOnline().then(setOnline).catch(() => setOnline(null)); };
  useEffect(refresh, []);

  const pair = async () => {
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6 || busy) return;
    setBusy(true); setMsg(null);
    try {
      await desktopClaim(digits);
      setCode('');
      setMsg('Paired. Your computer is ready. Swipe up on Alice’s orb to throw her there.');
      setTimeout(refresh, 4000);
    } catch (e) { setMsg(String((e as Error)?.message ?? e).slice(0, 200)); }
    finally { setBusy(false); }
  };

  return (
    <Card title="Desktop Alice" right={<Pill dot text={online === null ? 'Not checked' : online ? 'Computer open' : 'Computer not open'} color={online ? C.mint : C.sub} />}>
      <Text style={S.dim}>Throw Alice onto your computer: swipe up on her orb and she flies onto the screen and keeps the conversation going there, by voice or typing.</Text>
      <Text style={[S.dim, { color: C.ink }]}>New computer (Windows): get a link, open it on the computer, download and run Alice once. She installs and pairs with this phone by herself.</Text>
      <Btn icon="desktop-outline" title={setup ? 'Make a new setup link' : 'Set up on a computer'} onPress={() => { void makeLink(); }} />
      {setup ? <>
        <Text selectable style={{ fontFamily: F.semibold, color: C.ink }}>{setup}</Text>
        <Text style={S.dim}>Works once, for one hour. Send it to yourself, or type it into the computer’s browser.</Text>
        <View style={S.row}>
          <Btn kind="ghost" icon="copy-outline" title="Copy" onPress={() => { void Clipboard.setStringAsync(setup); setMsg('Link copied.'); }} />
          <Btn kind="ghost" icon="share-outline" title="Send" onPress={() => { void Share.share({ message: `Set up Alice on this computer: ${setup}` }).catch(() => {}); }} />
        </View>
      </> : null}
      <Text style={S.dim}>Or pair a computer that already has Alice open:</Text>
      <Text style={S.dim}>1. On your computer, open this page in Edge or Chrome (in Edge you can choose ⋯ → Apps → Install this site as an app, so she gets her own window):</Text>
      <Text selectable style={{ fontFamily: F.semibold, color: C.ink }}>{url || 'Set a server address first.'}</Text>
      {url ? <Btn kind="ghost" icon="copy-outline" title="Copy the address" onPress={() => { void Clipboard.setStringAsync(url); setMsg('Address copied. Paste it on your computer.'); }} /> : null}
      <Text style={S.dim}>2. Enter the 6-digit code it shows:</Text>
      <View style={S.row}>
        <TextInput value={code} onChangeText={(t) => setCode(t.replace(/[^\d ]/g, '').slice(0, 7))} keyboardType="number-pad" placeholder="123 456" placeholderTextColor={C.sub}
          accessibilityLabel="Code from your computer" maxLength={7}
          style={{ flex: 1, color: C.ink, fontFamily: F.semibold, fontSize: 20, letterSpacing: 4, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.06)' }} />
        <Btn title="Pair" disabled={busy || code.replace(/\D/g, '').length !== 6} onPress={() => { void pair(); }} />
      </View>
      <Btn kind="ghost" icon="refresh" title="Check if the computer is open" onPress={refresh} />
      {msg ? <Text accessibilityLiveRegion="polite" style={[S.dim, { color: C.ink }]}>{msg}</Text> : null}
    </Card>
  );
}
