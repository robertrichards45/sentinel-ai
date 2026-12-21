/**
 * Startup safety net (added 2026-12-05 after 0.27.1 closed itself 0.4 s after opening on Robert's iPhone:
 * the crash report showed React Native turning an uncaught JavaScript error into a native abort).
 *  - Any fatal JavaScript error is recorded (message + stack, no personal data), written straight to a file,
 *    and Alice shows it on screen instead of closing.
 *  - The error is sent to the diagnostics log as soon as Alice can reach her server, so it can be fixed.
 * Must be imported first (index.ts), before App and everything it imports.
 */
import React from 'react';
import { ScrollView, Text, View, Pressable } from 'react-native';
import { File, Paths } from 'expo-file-system';

type Crash = { at: number; msg: string; stack: string; where: string };
const crashes: Crash[] = [];
const listeners = new Set<() => void>();
const FILE = 'startup-errors.json';

function persist() {
  try { const f = new File(Paths.document, FILE); if (!f.exists) f.create(); f.write(JSON.stringify(crashes.slice(-10))); } catch {}
}
export function recordCrash(err: any, where: string) {
  crashes.push({ at: Date.now(), msg: String(err?.message ?? err).slice(0, 500), stack: String(err?.stack ?? '').slice(0, 1500), where });
  persist();
  listeners.forEach((f) => { try { f(); } catch {} });
  sendSoon();
}
/** Errors saved by an earlier run that couldn't send them (e.g. it closed too fast). */
export function previousCrashes(): Crash[] {
  try { const f = new File(Paths.document, FILE); return f.exists ? JSON.parse(f.textSync?.() ?? '[]') : []; } catch { return []; }
}
function clearSaved() { try { const f = new File(Paths.document, FILE); if (f.exists) f.delete(); } catch {} }

let sending = false;
function sendSoon() {
  if (sending) return; sending = true;
  setTimeout(async () => {
    try {
      const { note, flushDiary } = require('./diary');
      for (const c of [...previousCrashes()]) note('startup-error', { msg: c.msg, where: c.where, stack: c.stack.slice(0, 700), at: c.at });
      flushDiary();
      setTimeout(clearSaved, 15000);
    } catch {}
    sending = false;
  }, 3000);
}

// Catch fatal JS errors before anything else loads. Not passing them on to React Native's default handler
// is what keeps the app open (that handler aborts the process in a release build).
const EU: any = (globalThis as any).ErrorUtils;
if (EU?.getGlobalHandler) {
  const prev = EU.getGlobalHandler();
  EU.setGlobalHandler((err: any, fatal?: boolean) => {
    if (fatal) { recordCrash(err, 'global'); return; }
    prev?.(err, fatal);
  });
}
// An error saved by the last run gets sent this time.
if (previousCrashes().length) sendSoon();

export function useCrashes() {
  const [, set] = React.useState(0);
  React.useEffect(() => { const f = () => set((n) => n + 1); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  return crashes;
}

export function StartupError({ extra }: { extra?: string }) {
  const list = useCrashes();
  const last = list[list.length - 1];
  return (
    <View style={{ flex: 1, backgroundColor: '#05060F', padding: 24, paddingTop: 80 }}>
      <Text style={{ color: '#F2F4FF', fontSize: 24, fontWeight: '600', marginBottom: 12 }}>Alice hit a problem starting up</Text>
      <Text style={{ color: '#C3C8E2', fontSize: 16, lineHeight: 23, marginBottom: 16 }}>Instead of closing, she stopped here. The details below have been saved and are sent to Alice's diagnostics log so it can be fixed. You can close the app.</Text>
      <ScrollView style={{ flex: 1, backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 14, padding: 14 }}>
        <Text selectable style={{ color: '#FFC46B', fontSize: 14, marginBottom: 8 }}>{last?.msg ?? extra ?? 'Unknown error'}</Text>
        <Text selectable style={{ color: '#C3C8E2', fontSize: 12 }}>{last?.stack ?? ''}</Text>
      </ScrollView>
    </View>
  );
}

/** Wraps the whole app: a render error shows StartupError instead of a blank or closed app. */
export class Guard extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: any) { recordCrash(err, 'render'); }
  render() { return this.state.failed ? <StartupError /> : this.props.children; }
}

/** If any startup error is recorded while the app runs, show it (the rest of the app may be broken). */
export function withGuard(App: React.ComponentType<any>) {
  return function Guarded(props: any) {
    const list = useCrashes();
    if (list.length) return <StartupError />;
    return <Guard><App {...props} /></Guard>;
  };
}
