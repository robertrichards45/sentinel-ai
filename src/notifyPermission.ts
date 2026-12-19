import * as Notifications from 'expo-notifications';
import { Linking } from 'react-native';

export type NotifyStatus = 'granted' | 'denied' | 'undetermined';

export async function notifyStatus(): Promise<NotifyStatus> {
  try { const p = await Notifications.getPermissionsAsync(); return p.granted ? 'granted' : p.canAskAgain === false || p.status === 'denied' ? 'denied' : 'undetermined'; }
  catch { return 'undetermined'; }
}

/** iOS only lists an app under Settings → Notifications after the app has asked once. Ask the first time;
 *  if it was turned off before, the only way back is the app's page in iOS Settings. */
export async function turnOnNotifications(): Promise<NotifyStatus> {
  const now = await notifyStatus();
  if (now === 'granted') return now;
  if (now === 'denied') { await Linking.openSettings().catch(() => {}); return now; }
  try {
    const p = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } });
    return p.granted ? 'granted' : 'denied';
  } catch { return 'undetermined'; }
}

/** At start-up: ask once if Alice has never asked, so her Notifications switch exists in iOS Settings. */
export async function askForNotificationsOnce() {
  if ((await notifyStatus()) === 'undetermined') await turnOnNotifications();
}
