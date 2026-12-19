import React, { useEffect, useState } from 'react';
import { AppState, Text } from 'react-native';
import { Btn, C, Card, Pill, S } from '../ui';
import { NotifyStatus, notifyStatus, turnOnNotifications } from '../notifyPermission';

/** Settings card: whether Alice may send notifications, with the one button that fixes it. */
export function NotificationsCard() {
  const [st, setSt] = useState<NotifyStatus | null>(null);
  const refresh = () => { void notifyStatus().then(setSt); };
  useEffect(() => { refresh(); const sub = AppState.addEventListener('change', (a) => { if (a === 'active') refresh(); }); return () => sub.remove(); }, []);
  return (
    <Card title="Notifications" right={<Pill dot text={st === 'granted' ? 'On' : st === 'denied' ? 'Off' : 'Not set up'} color={st === 'granted' ? C.mint : C.sub} />}>
      <Text style={S.dim}>{st === 'granted' ? 'Alice can send you notifications: reminders, recaps and messages from your computer.'
        : st === 'denied' ? 'Notifications are off for Alice. Tap below to open her page in iPhone Settings, then tap Notifications and turn on Allow Notifications.'
        : 'Let Alice send you notifications, such as reminders, recaps and messages from your computer.'}</Text>
      {st !== 'granted' ? <Btn icon="notifications-outline" title={st === 'denied' ? 'Open iPhone Settings' : 'Turn on notifications'} onPress={() => { void turnOnNotifications().then(setSt); }} /> : null}
    </Card>
  );
}
