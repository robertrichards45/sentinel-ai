/**
 * Runs the user's own Siri Shortcuts ("Alice, lights off"), which can control HomeKit scenes, the thermostat
 * and other apps. iOS opens the Shortcuts app to run it and comes straight back to Alice afterwards.
 * Names the user lists in Settings are given to Alice so she can match what you say to the right shortcut.
 */
import { Linking, Platform } from 'react-native';
import { getSettings,contextRevision } from './settings';
import { note } from './diary';
import { pickShortcut,exactShortcut } from './matchCore';
import {isolated} from './contextScopeCore';
export { pickShortcut };


export async function runShortcut(name: string,review?:(title:string,body:string)=>Promise<(()=>boolean)|null>): Promise<string> {
  if (Platform.OS !== 'ios') return 'Siri Shortcuts are an iPhone feature. On Android I can control your smart home through Home Assistant, IFTTT or webhooks in Settings, Connections.';
  const rev=contextRevision();
  const valid=()=>rev===contextRevision()&&!isolated(getSettings())&&!getSettings().privacyMode;
  if(!valid())return 'Shortcuts unavailable in this context.';
  const pick=exactShortcut(name,getSettings().shortcuts??[]);
  if(!pick)return 'Use one exact, unique shortcut name configured in Alice Settings. Nothing was run.';
  const guard=review?await review('Run Siri Shortcut?',pick):()=>true;
  if(!guard||!guard()||!valid()||exactShortcut(name,getSettings().shortcuts??[])!==pick)return 'Shortcut cancelled or changed. Nothing was run.';
  const url = `shortcuts://x-callback-url/run-shortcut?name=${encodeURIComponent(pick)}&x-success=${encodeURIComponent('alice://done')}&x-error=${encodeURIComponent('alice://shortcut-failed')}`;
  if(!guard()||!valid())return 'Shortcut cancelled.';
  try { await Linking.openURL(url); } catch { return "I couldn't open Shortcuts on this iPhone."; }
  note('shortcut', { name: pick });
  return `Opened ${pick} in Shortcuts. Its result has not been verified.`;
}
