import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Updates from 'expo-updates';
import { BUILD_IDENTITY } from './buildIdentity';
import { readJson, writeJson } from './storage';
import { checkedBootState, crashSnapshot, failingComponent, needsSafeStart, redact, STABLE_AFTER_MS, type BootState, type CrashRecord } from './crashCore';

const FILE = 'crash-guard.json';
let state: BootState = { boots: 0, last: null };
let saving = Promise.resolve();
const save = () => { const copy = { ...state }; saving = saving.then(() => writeJson(FILE, copy)).catch(() => {}); return saving; };

export function recordFailure(component: string, error: unknown) {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  state = { ...state, last: { at: Date.now(), component: redact(component, 60), message: redact(message) } };
  void save();
}

export function diagnosticText() {
  const build = BUILD_IDENTITY ? `run ${BUILD_IDENTITY.run} (${BUILD_IDENTITY.sha.slice(0, 7)})` : 'development';
  return crashSnapshot({ build, runtime: Updates.runtimeVersion ?? null, update: Updates.isEmbeddedLaunch ? null : Updates.updateId ?? null,
    boots: state.boots, last: state.last, now: Date.now() });
}

// Record fatal JavaScript errors that never reach a React boundary, then let React Native handle them as before.
const errorUtils = (globalThis as any).ErrorUtils;
if (errorUtils?.getGlobalHandler && errorUtils?.setGlobalHandler) {
  const previous = errorUtils.getGlobalHandler();
  errorUtils.setGlobalHandler((error: unknown, fatal?: boolean) => {
    if (fatal) recordFailure('Startup or background task', error);
    previous?.(error, fatal);
  });
}

type Props = { load: () => React.ComponentType };
type View_ = { phase: 'loading' | 'safe' | 'running' | 'failed'; failure: CrashRecord | null; App: React.ComponentType | null; copied: boolean };

/** Keeps Alice usable when a screen or start-up step throws: shows what failed and how to recover. */
export class CrashGuard extends React.Component<Props, View_> {
  state: View_ = { phase: 'loading', failure: null, App: null, copied: false };
  private stable?: ReturnType<typeof setTimeout>;

  async componentDidMount() {
    state = checkedBootState(await readJson<unknown>(FILE, {}));
    const safe = needsSafeStart(state);
    state = { ...state, boots: state.boots + 1 };
    await save();
    if (safe) this.setState({ phase: 'safe', failure: state.last });
    else this.start();
  }
  componentWillUnmount() { if (this.stable) clearTimeout(this.stable); }

  static getDerivedStateFromError() { return { phase: 'failed' as const }; }
  componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
    // A crash means this start did not finish, so it must not later count as stable.
    if (this.stable) clearTimeout(this.stable);
    this.stable = undefined;
    recordFailure(failingComponent(info?.componentStack), error);
    this.setState({ failure: state.last });
  }

  private start = () => {
    let App: React.ComponentType;
    try { App = this.props.load(); } catch (error) {
      recordFailure('Start-up', error);
      this.setState({ phase: 'failed', failure: state.last });
      return;
    }
    if (this.stable) clearTimeout(this.stable);
    this.stable = setTimeout(() => { state = { ...state, boots: 0 }; void save(); }, STABLE_AFTER_MS);
    this.setState({ phase: 'running', App, copied: false });
  };

  private copy = async () => { await Clipboard.setStringAsync(diagnosticText()); this.setState({ copied: true }); };
  private restart = () => { Updates.reloadAsync().catch(() => this.start()); };

  render() {
    const { phase, App, failure, copied } = this.state;
    if (phase === 'running' && App) return <App />;
    if (phase === 'loading') return <View style={{ flex: 1, backgroundColor: '#05070A' }} />;
    const title = phase === 'safe' ? 'Alice closed during the last few starts' : 'Something in Alice stopped working';
    const body = phase === 'safe'
      ? 'Your notes, memory and settings are untouched. You can start Alice normally, or copy a diagnostic first so the problem can be traced.'
      : 'Your notes, memory and settings are untouched. Try again, or restart Alice. The diagnostic below has no personal content.';
    const button = (label: string, onPress: () => void, primary = false) => (
      <Pressable accessibilityRole="button" onPress={onPress} style={{ marginTop: 12, paddingVertical: 14, borderRadius: 14, alignItems: 'center',
        backgroundColor: primary ? '#7C9CFF' : 'rgba(255,255,255,0.08)' }}>
        <Text style={{ color: primary ? '#05070A' : '#E8ECF4', fontSize: 16, fontWeight: '600' }}>{label}</Text>
      </Pressable>);
    return (
      <ScrollView style={{ flex: 1, backgroundColor: '#05070A' }} contentContainerStyle={{ padding: 24, paddingTop: 80 }}>
        <Text accessibilityRole="header" style={{ color: '#E8ECF4', fontSize: 24, fontWeight: '700' }}>{title}</Text>
        <Text style={{ color: '#A8B0C0', fontSize: 15, marginTop: 12, lineHeight: 22 }}>{body}</Text>
        {failure ? <Text selectable style={{ color: '#A8B0C0', fontSize: 13, marginTop: 16, fontFamily: 'Menlo' }}>{`${failure.component}: ${failure.message}`}</Text> : null}
        {button(phase === 'safe' ? 'Start Alice' : 'Try again', this.start, true)}
        {button('Restart Alice', this.restart)}
        {button(copied ? 'Diagnostic copied' : 'Copy diagnostic', () => { void this.copy(); })}
      </ScrollView>);
  }
}
