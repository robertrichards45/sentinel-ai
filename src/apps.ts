/**
 * "Alice, open Spotify." Opens apps by their iPhone link. For an app that isn't in Alice's list, she runs a
 * Siri Shortcut called "Open <App>" if you've made one (Shortcuts app: new shortcut, Open App action, name it
 * "Open <App>", and add that name in Settings, Siri Shortcuts).
 */
import { Linking, Platform } from 'react-native';
import * as IntentLauncher from 'expo-intent-launcher';
import { appUrl, androidPackage } from './appsCore';
import { getSettings } from './settings';
import { runShortcut } from './shortcutsRun';
import { note } from './diary';
import {portalId,portalLabel,safePortalUrl} from './portalCore';

export async function openApp(name: string): Promise<string> {
  const id=portalId(name);
  if(id){const label=portalLabel(id);if(getSettings().privacyMode)return 'Privacy mode is on. Portal links are disabled.';const url=safePortalUrl(getSettings().companionPortals?.[id]);if(!url)return 'Set a verified HTTPS address for '+label+' in Settings, Companion apps. No connection is configured.';try{await Linking.openURL(url);return 'Opening '+label+' in your browser. Sign in there; Alice has not accessed any records.';}catch{return 'Could not open '+label+'. Check its address in Settings.';}}

  if (Platform.OS === 'android') {
    const p = androidPackage(name);
    if (!p) return `I don't know ${name}'s Android app yet. Tell me its exact name as it shows in the Play Store and I'll learn it in the next update.`;
    try { await IntentLauncher.openApplication(p.pkg); note('open-app', { app: p.label }); return `Opening ${p.label}.`; }
    catch { return `${p.label} doesn't seem to be installed.`; }
  }
  const a = appUrl(name);
  if (a) {
    try { await Linking.openURL(a.url); note('open-app', { app: a.label }); return `Opening ${a.label}.`; }
    catch { return `${a.label} doesn't seem to be installed.`; }
  }
  const sc = (getSettings().shortcuts ?? []).find((s) => s.toLowerCase() === `open ${name.toLowerCase()}`);
  if (sc) return runShortcut(sc);
  return `I can't open ${name} directly yet. In the Shortcuts app, make a shortcut that opens it, name it "Open ${name}", and add that name in Alice's Settings under Siri Shortcuts. Then just ask me again.`;
}
