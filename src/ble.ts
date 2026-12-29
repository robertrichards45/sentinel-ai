import { note } from './diary';
import { BleManager, Device, Subscription, State } from 'react-native-ble-plx';
import { Buffer } from 'buffer';
import { PermissionsAndroid, Platform } from 'react-native';
import { getSettings, onSettings } from './settings';
import { ECHO_3A, helloSequence, GLASSES_COMMANDS, GlassesCommand, UUID, ADV_NAME, ADV_COMPANY_ID, GlassesEvent, parseChannelA, parseChannelB, parseAdvert, hex } from './protocol';

export type LinkState = 'bluetooth-off' | 'idle' | 'scanning' | 'connecting' | 'connected' | 'error';
export type PacketLogEntry = { t: number; ch: string; hex: string };

/**
 * SAFETY: writes are OFF. No command format has been verified yet.
 * Even when enabled later, the firmware-update service (FEF5) is permanently blocked.
 */
export const WRITES_ENABLED = false;
const WRITE_ALLOWLIST = new Set<string>([UUID.SVC_A, UUID.SVC_B, UUID.SVC_C]);

const b64ToBytes = (s: string | null) => (s ? new Uint8Array(Buffer.from(s, 'base64')) : new Uint8Array());

class GlassesLink {
  readonly manager = new BleManager();
  device: Device | null = null;
  state: LinkState = 'idle';
  mac: string | null = null;
  log: PacketLogEntry[] = [];
  private subs: Subscription[] = [];
  private listeners = new Set<(e: GlassesEvent | { kind: 'link'; state: LinkState; detail?: string }) => void>();
  private wantConnected = false;
  get wantsConnection() { return this.wantConnected; }

  on(fn: (e: any) => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit(e: any) {
    this.listeners.forEach((fn) => fn(e));
  }
  private setState(s: LinkState, detail?: string) {
    if (s !== this.state) note('glasses-link', { state: s, detail });
    this.state = s;
    this.emit({ kind: 'link', state: s, detail });
  }
  private record(ch: string, b: Uint8Array) {
    this.log.push({ t: Date.now(), ch, hex: hex(b) });
    if (this.log.length > 5000) this.log.splice(0, 1000);
  }

  /** Auto-reconnect: retry with growing gaps (3 s .. 30 s) until connected or the user disconnects. */
  private reconnecting = false;
  private async reconnectLoop() {
    if (this.reconnecting) return;
    this.reconnecting = true;
    let wait = 3000;
    try {
      while (this.wantConnected && this.state !== 'connected') {
        await new Promise((r) => setTimeout(r, wait));
        if (!this.wantConnected || (this.state as LinkState) === 'connected') break;
        try { await this.connect(); } catch (e: any) { note('reconnect-failed', { msg: String(e?.message ?? e) }); }
        wait = Math.min(wait * 2, 30000);
      }
    } finally { this.reconnecting = false; }
  }

  /** Find the glasses: first among peripherals iOS already has connected, then by scanning. */
  async connect(): Promise<void> {
    this.wantConnected = true;
    if (Platform.OS === 'android') {
      // Android 12+ asks separately for finding and connecting to nearby Bluetooth devices.
      const r = await PermissionsAndroid.requestMultiple([PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]).catch(() => ({} as any));
      if (Object.values(r).some((v) => v === 'denied' || v === 'never_ask_again')) {
        this.setState('error', 'Alice needs the Nearby devices permission to find your glasses. Allow it in Settings, Apps, Alice, Permissions.');
        return;
      }
    }
    const bt = await this.manager.state();
    if (bt !== State.PoweredOn) {
      this.setState('bluetooth-off', String(bt));
      note('bluetooth-state', { state: String(bt) });
      // Wait for Bluetooth up to 20 s (with clean abort on disconnect so listeners/timers never leak).
      const powered = await new Promise<boolean>((res) => {
        let done = false;
        const finish = (ok: boolean) => { if (!done) { done = true; sub.remove(); clearInterval(poll); clearTimeout(limit); res(ok); } };
        const sub = this.manager.onStateChange((st) => { if (st === State.PoweredOn) finish(true); else if (!this.wantConnected) finish(false); }, true);
        const poll = setInterval(async () => {
          if (!this.wantConnected) { finish(false); return; }
          try { if ((await this.manager.state()) === State.PoweredOn) finish(true); } catch {}
        }, 2000);
        const limit = setTimeout(() => finish(false), 20000);
      });
      if (!powered) return;
      note('bluetooth-state', { state: 'PoweredOn' });
    }
    // Already connected at system level (common: iPhone keeps the glasses linked)
    const known = await this.manager.connectedDevices([UUID.SVC_A, UUID.SVC_FIRMWARE_UPDATE]);
    if (known.length) return this.attach(known[0]);

    this.setState('scanning');
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.manager.stopDeviceScan();
        this.setState('error', 'Glasses not found. Close Wheat Pro, keep glasses on and near the phone, then try again.');
        reject(new Error('not found'));
      }, 20000);
      this.manager.startDeviceScan(null, { allowDuplicates: false }, (err, d) => {
        if (err) { clearTimeout(timer); this.setState('error', err.message); reject(err); return; }
        if (!d) return;
        const mfg = b64ToBytes(d.manufacturerData);
        const isG2 = (d.localName ?? d.name) === ADV_NAME || (mfg.length >= 2 && parseAdvert(mfg).company === ADV_COMPANY_ID);
        if (!isG2) return;
        if (mfg.length >= 14) this.mac = parseAdvert(mfg).mac ?? null;
        clearTimeout(timer);
        this.manager.stopDeviceScan();
        this.attach(d).then(resolve, reject);
      });
    });
  }

  private async attach(d: Device) {
    this.setState('connecting');
    const dev = (await d.isConnected()) ? d : await d.connect({ timeout: 15000 });
    await Promise.race([dev.discoverAllServicesAndCharacteristics(), new Promise((_, rej) => setTimeout(() => rej(new Error('service discovery timed out')), 15000))]);
    this.device = dev;
    this.subs.push(
      dev.onDisconnected(() => {
        this.cleanup();
        this.setState('idle', 'Glasses disconnected');
        if (this.wantConnected) this.reconnectLoop(); // keeps trying until the glasses are back
      }),
    );
    // Listen-only: enabling notifications is the same step the capture tool used.
    const watch = (svc: string, ch: string, label: string, parse: (b: Uint8Array) => GlassesEvent) =>
      this.subs.push(
        dev.monitorCharacteristicForService(svc, ch, (err, c) => {
          if (err || !c) return;
          const b = b64ToBytes(c.value);
          this.record(label, b);
          const ev = parse(b);
          if (ev.kind === 'address') this.mac = ev.mac;
          if (label === 'A' && b[0] === 0x3a) this.writeA(ECHO_3A).catch(() => {});
          this.emit(ev);
        }),
      );
    watch(UUID.SVC_A, UUID.A_NOTIFY, 'A', parseChannelA);
    watch(UUID.SVC_B, UUID.B_NOTIFY, 'B', parseChannelB);
    // NEVER subscribe to channel C (FA00/EA01): the glasses drop their headphones (audio) link within
    // 0.25 s whenever it is switched on (seen 3 times, capture 2026-11-26 03:23/03:34/03:41). The official app never uses it.
    this.setState('connected');
    // Headset mode: ask the glasses to join the iPhone as Bluetooth headphones, so Alice (and music) play through them.
    setTimeout(() => { if (getSettings().glassesAudio) this.syncAudio(); }, 500);
  }

  /** The ONLY write path in the app. Blocks the firmware-update service unconditionally. */
  async safeWrite(service: string, characteristic: string, bytes: Uint8Array) {
    const svc = service.toLowerCase();
    if (svc === UUID.SVC_FIRMWARE_UPDATE) throw new Error('BLOCKED: firmware-update service is never written.');
    if (!WRITE_ALLOWLIST.has(svc)) throw new Error('BLOCKED: service not on the allowlist.');
    if (!WRITES_ENABLED) throw new Error('Writes are disabled until command formats are verified.');
    if (!this.device) throw new Error('Not connected');
    this.record('W:' + svc.slice(4, 8), bytes);
    await this.device.writeCharacteristicWithResponseForService(svc, characteristic, Buffer.from(bytes).toString('base64'));
  }

  /**
   * The only commands Alice sends to the glasses: exact byte strings copied from the official app's
   * Bluetooth traffic (iPhone Bluetooth log, 2026-11-26), written to 57FF/33F5 only. Anything else is refused.
   * FEF5 (firmware update) cannot be reached from here.
   */
  async glassesCommand(name: GlassesCommand) {
    const hexStr = GLASSES_COMMANDS[name];
    if (!hexStr) throw new Error('BLOCKED: unknown command');
    const bytes = new Uint8Array(Buffer.from(hexStr, 'hex'));
    try {
      if (!this.device) throw new Error('glasses not connected');
      this.record('W:57ff', bytes);
      await this.device.writeCharacteristicWithResponseForService(UUID.SVC_B, UUID.B_WRITE, Buffer.from(bytes).toString('base64'));
      this.lastCommand = { name, at: Date.now() };
      note('glasses-cmd', { name });
    } catch (e: any) {
      const msg = String(e?.message ?? e);
      this.log.push({ t: Date.now(), ch: 'ERR', hex: `${name}: ${msg}` });
      this.lastCommand = { name, at: Date.now(), error: msg };
      note('glasses-cmd-error', { name, msg });
      throw e;
    } finally {
      this.emit({ kind: 'command', ...this.lastCommand });
    }
  }
  lastCommand: { name: GlassesCommand; at: number; error?: string } | null = null;

  /** Channel A (56FF/33F3) writes: only the official app's hello and the 3a echo, nothing else. */
  private async writeA(bytes: Uint8Array) {
    if (!this.device) throw new Error('glasses not connected');
    this.record('W:56ff', bytes);
    await this.device.writeCharacteristicWithResponseForService(UUID.SVC_A, UUID.A_WRITE, Buffer.from(bytes).toString('base64'));
  }

  /** Keep headset mode in step with the setting: on connect, once settings have loaded, and when toggled. */
  private syncing = false;
  private lastSync = 0;
  syncAudio(force = false) {
    if (this.state !== 'connected') return;
    const want = getSettings().glassesAudio;
    if (!want) return;
    // One hello at a time, and not twice in a row (connect + settings load both ask for it).
    if (this.syncing || (!force && Date.now() - this.lastSync < 8000)) return;
    this.syncing = true; this.lastSync = Date.now();
    // Exactly the official app's order: hello on channel A (about 0.4 s apart), then the headphones request.
    (async () => {
      for (const b of helloSequence()) { await this.writeA(b); await new Promise((r) => setTimeout(r, 400)); }
      await this.glassesCommand('audioOn');
    })().catch((e) => { this.log.push({ t: Date.now(), ch: 'ERR', hex: `hello: ${String(e?.message ?? e)}` }); note('hello-error', { msg: String(e?.message ?? e) }); })
      .finally(() => { this.syncing = false; });
  }

  async disconnect() {
    this.wantConnected = false;
    const d = this.device;
    this.cleanup();
    if (d) await d.cancelConnection().catch(() => {});
    this.setState('idle');
  }

  private cleanup() {
    this.subs.forEach((s) => s.remove());
    this.subs = [];
    this.device = null;
  }
}

export const glasses = new GlassesLink();

// Headphones watchdog: if the glasses are connected for data but iPhone audio is not going to them,
// repeat the official app's hello + headphones request (at most once a minute).
import { AudioManager } from 'react-native-audio-api';
setInterval(async () => {
  const st = getSettings();
  if (!st.glassesModel || st.glassesModel === 'none' || glasses.state !== 'connected' || !st.glassesAudio) return;
  try {
    const info = await AudioManager.getDevicesInfo();
    const all = [...(info.currentOutputs ?? []), ...(info.availableInputs ?? [])];
    const onGlasses = all.some((d) => /g2/i.test(d.name) || /bluetooth/i.test(d.category));
    if (!onGlasses) { note('headphones-missing'); glasses.syncAudio(true); }
  } catch {}
}, 60000);

// Settings load after the app may already have connected: re-send headset mode when the setting is (re)read or changed.
let lastWant: boolean | null = null;
onSettings((s) => {
  if (s.glassesAudio === lastWant) return;
  lastWant = s.glassesAudio;
  glasses.syncAudio();
});
