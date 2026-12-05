/**
 * What Alice can and can't use right now, in plain words, with how to fix each one (requested
 * 2026-12-05: "a capability map showing current access and missing permissions").
 */
import { Linking, Platform } from 'react-native';
import * as Calendar from 'expo-calendar';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as ImagePicker from 'expo-image-picker';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { AudioManager } from 'react-native-audio-api';
import { getPermissionsAsync as contactsPerm } from 'expo-contacts';

export type Access = { key: string; label: string; ok: boolean | null; why: string; ask?: () => Promise<unknown> };
const granted = (p: any) => !!(p?.granted || p?.status === 'granted' || p === 'Granted');

export async function accessMap(): Promise<Access[]> {
  const row = async (key: string, label: string, why: string, check: () => Promise<any>, ask?: () => Promise<unknown>): Promise<Access> => {
    try { return { key, label, why, ok: granted(await check()), ask }; } catch { return { key, label, why, ok: null, ask }; }
  };
  return Promise.all([
    row('mic', 'Microphone', 'talking to Alice and "Hey Alice"', () => AudioManager.checkRecordingPermissions(), () => AudioManager.requestRecordingPermissions()),
    row('speech', 'Speech recognition', '"Hey Alice" and no-signal mode', () => ExpoSpeechRecognitionModule.getPermissionsAsync(), () => ExpoSpeechRecognitionModule.requestPermissionsAsync()),
    row('calendar', 'Calendar', 'adding, finding and moving events', () => Calendar.getCalendarPermissions(), () => Calendar.requestCalendarPermissions()),
    row('reminders', 'Reminders', 'reminders and lists', () => (Platform.OS === 'ios' ? Calendar.getRemindersPermissions() : Promise.resolve({ granted: true })), () => Calendar.requestRemindersPermissions()),
    row('location', 'Location', 'weather, directions, "where am I", leave-time alerts', () => Location.getForegroundPermissionsAsync(), () => Location.requestForegroundPermissionsAsync()),
    row('contacts', 'Contacts', 'calling and texting people by name', () => contactsPerm()),
    row('notifications', 'Notifications', 'alarms, and timers if Alice was stopped', () => Notifications.getPermissionsAsync(), () => Notifications.requestPermissionsAsync()),
    row('camera', 'Camera', 'Show Alice and scanning', () => ImagePicker.getCameraPermissionsAsync(), () => ImagePicker.requestCameraPermissionsAsync()),
    row('photos', 'Photos', 'showing Alice a photo', () => ImagePicker.getMediaLibraryPermissionsAsync(), () => ImagePicker.requestMediaLibraryPermissionsAsync()),
  ]);
}

/** Ask for one again; if iPhone won't ask twice, open Alice's page in the Settings app. */
export async function fixAccess(a: Access): Promise<boolean> {
  if (a.ask) { try { const r = await a.ask(); if (granted(r)) return true; } catch {} }
  await Linking.openSettings().catch(() => {});
  return false;
}
export const openAppSettings = () => Linking.openSettings();
