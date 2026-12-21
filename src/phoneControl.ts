/** iPhone settings by voice through the "Alice Phone" shortcut (Apple's sanctioned route; see docs/IPHONE_SHORTCUT.md).
 *  iOS briefly shows Shortcuts while it runs, then returns. */
import { Linking, Platform } from 'react-native';
import { note } from './diary';
import { phoneCommand, PHONE_SHORTCUT, FORBIDDEN } from './phoneControlCore';

export async function phoneControl(a: { setting: string; value?: string; request?: string }): Promise<string> {
  if (Platform.OS !== 'ios') return 'Phone settings by voice are set up for iPhone.';
  const forbidden = FORBIDDEN.find((f) => f.re.test(`${a.request ?? ''} ${a.setting} ${a.value ?? ''}`));
  if (forbidden) return forbidden.why;
  const c = phoneCommand(a.setting, a.value ?? '');
  if ('error' in c) return c.error;
  const url = `shortcuts://x-callback-url/run-shortcut?name=${encodeURIComponent(PHONE_SHORTCUT)}&input=text&text=${encodeURIComponent(c.text)}&x-success=${encodeURIComponent('alice://done')}&x-error=${encodeURIComponent('alice://shortcut-failed')}`;
  try { await Linking.openURL(url); } catch { return "I couldn't open Shortcuts on this iPhone."; }
  note('phone-control', { s: c.setting.length });
  return `${c.label}. (If nothing changed, the "${PHONE_SHORTCUT}" shortcut isn't set up yet — Home → Phone controls shows how, once.)`;
}
