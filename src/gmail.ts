/**
 * Gmail by voice: "any new emails?", "read the second one", "reply: sounds good, see you at 3",
 * "email Kylee about Saturday", "archive that". Runs entirely on the phone: Alice signs in to Google with
 * your permission (Settings, Connections, Connect Gmail), keeps the sign-in in the iPhone Keychain and talks
 * to Gmail directly — your email never passes through Alice's server. Sending always happens only after you
 * confirm what she'll send.
 */
import * as WebBrowser from 'expo-web-browser';
import * as Crypto from 'expo-crypto';
import { Alert, AppState, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { Contact, ContactField, requestPermissionsAsync as contactsPermission } from 'expo-contacts';
import { Buffer } from 'buffer';
import { note } from './diary';
import { getSettings } from './settings';
import { gmailText, buildRaw, mailboxAddress, Msg, describeList } from './gmailCore';

const CLIENT_ID: string = (Constants.expoConfig?.extra as any)?.googleIosClientId ?? '';
const SCHEME = CLIENT_ID ? `com.googleusercontent.apps.${CLIENT_ID.replace('.apps.googleusercontent.com', '')}` : '';
const REDIRECT = `${SCHEME}:/oauth2redirect`;
const SCOPES = ['https://www.googleapis.com/auth/gmail.modify', 'openid', 'email'];
const KC = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';

let access: { token: string; exp: number } | null = null;
let lastList: Msg[] = [];
let lastOpened: Msg | null = null;
let accountEpoch = 0;
let writeBusy = false;

const b64url = (b: Uint8Array | Buffer) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export const gmailConfigured = () => !!CLIENT_ID && Platform.OS === 'ios';
export async function gmailConnected() { return !!(await SecureStore.getItemAsync('gmail-refresh', KC).catch(() => null)); }

/** Opens Google's sign-in page; you pick the account and allow Alice. */
export async function connectGmail(): Promise<string> {
  if (!CLIENT_ID) return 'Gmail is not set up in this build yet.';
  if (Platform.OS !== 'ios') return 'Gmail works on the iPhone version for now. The Android version needs its own Google key, which is coming.';
  const verifier = b64url(Crypto.getRandomBytes(32));
  const challenge = (await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const state = b64url(Crypto.getRandomBytes(12));
  const url = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(CLIENT_ID)}&redirect_uri=${encodeURIComponent(REDIRECT)}&response_type=code&scope=${encodeURIComponent(SCOPES.join(' '))}&code_challenge=${challenge}&code_challenge_method=S256&state=${state}&access_type=offline&prompt=consent`;
  const r = await WebBrowser.openAuthSessionAsync(url, REDIRECT);
  if (r.type !== 'success' || !r.url) return 'Gmail sign-in was cancelled.';
  const q = new URL(r.url.replace(':/oauth2redirect', '://oauth2redirect')).searchParams;
  if (q.get('state') !== state || !q.get('code')) return 'Gmail sign-in did not finish. Try again.';
  const tok = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `client_id=${encodeURIComponent(CLIENT_ID)}&code=${encodeURIComponent(q.get('code')!)}&code_verifier=${verifier}&redirect_uri=${encodeURIComponent(REDIRECT)}&grant_type=authorization_code`,
  }).then((x) => x.json());
  if (!tok.refresh_token) { note('gmail-error', { step: 'token', err: tok.error ?? 'no refresh' }); return 'Google didn\'t give access. Try Connect Gmail again.'; }
  await SecureStore.setItemAsync('gmail-refresh', tok.refresh_token, KC);
  accountEpoch++; lastList = []; lastOpened = null;
  access = { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
  note('gmail-connected', {});
  return 'Gmail connected. Ask me "any new emails?"';
}

export async function disconnectGmail() { accountEpoch++; access = null; lastList = []; lastOpened = null; await SecureStore.deleteItemAsync('gmail-refresh', KC).catch(() => {}); }

async function token(): Promise<string> {
  if (access && Date.now() < access.exp) return access.token;
  const epoch = accountEpoch;
  const refresh = await SecureStore.getItemAsync('gmail-refresh', KC).catch(() => null);
  if (!refresh) throw new Error('Gmail isn\'t connected. Tap Connect Gmail in Settings, under Connections.');
  const tok = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `client_id=${encodeURIComponent(CLIENT_ID)}&refresh_token=${encodeURIComponent(refresh)}&grant_type=refresh_token`,
  }).then((x) => x.json());
  if (epoch !== accountEpoch) throw new Error('Gmail account changed. Try again.');
  if (!tok.access_token) { if (tok.error === 'invalid_grant') await disconnectGmail(); throw new Error('Gmail sign-in expired. Tap Connect Gmail in Settings again.'); }
  access = { token: tok.access_token, exp: Date.now() + (tok.expires_in - 60) * 1000 };
  return access.token;
}

async function api(path: string, init: RequestInit = {}): Promise<any> {
  if (getSettings().privacyMode) throw new Error('Privacy mode is on. Gmail is unavailable.');
  const epoch = accountEpoch;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const credential = await token();
    if (epoch !== accountEpoch || getSettings().privacyMode) throw new Error('Gmail account or privacy settings changed. Try again.');
    const r = await fetch(`${API}${path}`, { ...init, signal: ctl.signal, headers: { Authorization: `Bearer ${credential}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
    if (epoch !== accountEpoch) throw new Error('Gmail account changed during the request. Check the original account before retrying.');
    if (!r.ok) { note('gmail-error', { path: path.split('?')[0], status: r.status }); throw new Error(`Gmail answered ${r.status}.`); }
    return r.status === 204 ? {} : r.json();
  } finally { clearTimeout(t); }
}

const header = (m: any, n: string) => (m.payload?.headers ?? []).find((h: any) => h.name.toLowerCase() === n.toLowerCase())?.value ?? '';
const toMsg = (m: any): Msg => ({ id: m.id, threadId: m.threadId, from: header(m, 'From'), subject: header(m, 'Subject'), date: header(m, 'Date'), snippet: m.snippet ?? '', messageId: header(m, 'Message-ID'), unread: (m.labelIds ?? []).includes('UNREAD') });

/** "Any new emails?" / "emails from Kylee" / "emails about the lease". */
export async function checkEmail(query?: string, count = 5): Promise<string> {
  const epoch = accountEpoch;
  const q = query?.trim() ? query.trim() : 'is:unread in:inbox newer_than:3d';
  const list = await api(`/messages?maxResults=${Math.min(10, Math.max(1, count))}&q=${encodeURIComponent(q)}`);
  const ids: string[] = (list.messages ?? []).map((x: any) => x.id);
  const messages = await Promise.all(ids.map((id) => api(`/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=Message-ID`).then(toMsg)));
  if (epoch !== accountEpoch) return 'Gmail account changed. Search again.';
  lastList = messages; lastOpened = null;
  note('gmail-check', { n: lastList.length, query: !!query });
  return describeList(lastList, !query);
}

function pick(which?: string | number): Msg | null {
  if (which === undefined || which === '' || which === 'that' || which === 'it' || which === 'last') return lastOpened ?? lastList[0] ?? null;
  const n = typeof which === 'number' ? which : Number(String(which).match(/\d+/)?.[0] ?? NaN) || ({ first: 1, second: 2, third: 3, fourth: 4, fifth: 5 } as Record<string, number>)[String(which).toLowerCase().replace(/\s*one$/, '')];
  if (n && lastList[n - 1]) return lastList[n - 1];
  const w = String(which).toLowerCase();
  return lastList.find((m) => m.from.toLowerCase().includes(w) || m.subject.toLowerCase().includes(w)) ?? null;
}

export async function readEmail(which?: string | number): Promise<string> {
  if (!lastList.length && !lastOpened) await checkEmail();
  const m = pick(which);
  if (!m) return 'Which email? Say "any new emails?" first, then "read the first one".';
  const epoch = accountEpoch;
  const full = await api(`/messages/${m.id}?format=full`);
  if (epoch !== accountEpoch) return 'Gmail account changed. Search again.';
  lastOpened = { ...m, ...toMsg(full) };
  // Reading or summarizing should not silently change the unread state.
  return `From ${lastOpened.from.replace(/<.*>/, '').trim()}, "${lastOpened.subject}": ${gmailText(full.payload).slice(0, 2500) || lastOpened.snippet}`;
}

async function emailFor(who: string): Promise<string | null> {
  const direct = mailboxAddress(who);
  if (direct) return direct;
  const p = await contactsPermission().catch(() => null);
  if (!p?.granted) return null;
  const fields = [ContactField.FULL_NAME, ContactField.NICKNAME, ContactField.EMAILS] as const;
  const list: any[] = await Contact.getAllDetails(fields as any, { name: who }).catch(() => []);
  const addresses = [...new Set<string>(list.flatMap((c) => (c.emails ?? []).map((e: any) => mailboxAddress(String(e.address ?? e.email ?? '')))).filter((e): e is string => !!e))];
  return addresses.length === 1 ? addresses[0] : null;
}

/** Native approval is mandatory for external mail writes; a model saying "yes" is not authorization.
 * No background sends. One pending write at a time, with expiration and account-change protection. */
async function approvedMailWrite(title: string, preview: string, epoch: number, write: () => Promise<string>): Promise<string> {
  if (writeBusy) return 'Another email action is awaiting approval. Finish it first.';
  if (AppState.currentState !== 'active' || getSettings().privacyMode || epoch !== accountEpoch) return 'Open Alice and review this email action on screen. Nothing was changed.';
  writeBusy = true;
  try {
    const approved = await new Promise<boolean>((resolve) => {
      let done = false;
      const finish = (ok: boolean) => { if (done) return; done = true; clearTimeout(timer); resolve(ok); };
      const timer = setTimeout(() => finish(false), 60_000);
      Alert.alert(title, preview, [
        { text: 'Cancel', style: 'cancel', onPress: () => finish(false) },
        { text: 'Confirm', onPress: () => finish(true) },
      ], { cancelable: true, onDismiss: () => finish(false) });
    });
    if (!approved || AppState.currentState !== 'active' || getSettings().privacyMode || epoch !== accountEpoch) return 'Email action cancelled or expired. Nothing was changed.';
    return await write();
  } finally { writeBusy = false; }
}

/** Resolve the actual address before asking for approval. */
export async function sendEmail(to: string, subject: string, body: string): Promise<string> {
  const epoch = accountEpoch;
  const addr = await emailFor(to);
  if (!addr) return `I couldn't resolve one unique email address for ${to}. Please say the exact address.`;
  if (body.length > 1800 || subject.length > 200) return 'This email is too long for the approval preview. Use a mail draft to review it. Nothing was sent.';
  const raw = buildRaw({ to: addr, subject, body });
  return approvedMailWrite('Send email?', `To: ${addr}\nSubject: ${subject}\n\n${body}`, epoch, async () => {
    await api('/messages/send', { method: 'POST', body: JSON.stringify({ raw: b64url(Buffer.from(raw, 'utf8')) }) });
    note('gmail-send', {});
    return `Sent to ${addr}.`;
  });
}

export async function replyEmail(body: string, which?: string | number): Promise<string> {
  const m = which !== undefined ? pick(which) : lastOpened ?? lastList[0] ?? null;
  if (!m) return 'Which email should I reply to?';
  const to = mailboxAddress(m.from);
  if (!to) return 'The original sender address could not be resolved safely. Nothing was sent.';
  const subject = /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`;
  if (body.length > 1800 || subject.length > 200) return 'This reply is too long for the approval preview. Use a mail draft to review it. Nothing was sent.';
  const raw = buildRaw({ to, subject, body, inReplyTo: m.messageId });
  return approvedMailWrite('Send reply?', `To: ${to}\nSubject: ${subject}\n\n${body}`, accountEpoch, async () => {
    await api('/messages/send', { method: 'POST', body: JSON.stringify({ raw: b64url(Buffer.from(raw, 'utf8')), threadId: m.threadId }) });
    note('gmail-reply', {});
    return `Replied to ${to.replace(/<.*>/, '').trim()}.`;
  });
}

export async function archiveEmail(which?: string | number): Promise<string> {
  const m = pick(which);
  if (!m) return 'Which email should I archive?';
  return approvedMailWrite('Archive email?', `From: ${m.from}\nSubject: ${m.subject}`, accountEpoch, async () => {
    await api(`/messages/${m.id}/modify`, { method: 'POST', body: JSON.stringify({ removeLabelIds: ['INBOX'] }) });
    lastList = lastList.filter((x) => x.id !== m.id);
    if (lastOpened?.id === m.id) lastOpened = null;
    return `Archived "${m.subject}".`;
  });
}
