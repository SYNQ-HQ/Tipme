import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import {
  PHONE_ALERT_KINDS,
  type PhoneAlertKind,
  type PhonePlatform,
} from '@tipme/contracts';

export const PLATFORM: PhonePlatform =
  Platform.OS === 'android' ? 'android' : 'ios';

/** May TipMe show notifications here: yes; the person hasn't been asked; they said no. */
export type May = 'yes' | 'ask' | 'no';
/** What the app asks of the phone itself. The demo has a pretend one (demo/phone.ts). */
export interface Phone {
  may: () => Promise<May>;
  /** The phone's own question. It is only ever asked after someone pressed a button that says so. */
  ask: () => Promise<May>;
  /** Where Apple or Google reaches this phone. Throws when they give none. */
  address: () => Promise<string>;
  /** They gave the phone a new one. */
  moved: (heard: (address: string) => void) => () => void;
}

/** As Android's own settings list them. The server sends each to its own channel. */
const CHANNELS: Record<PhoneAlertKind, string> = {
  tips: 'Tips',
  withdrawals: 'Withdrawals',
  account: 'Problems with your account',
};

const mayOf = (said: Notifications.NotificationPermissionsStatus): May =>
  said.granted ? 'yes' : said.canAskAgain ? 'ask' : 'no';

export const phone: Phone = {
  may: async () => mayOf(await Notifications.getPermissionsAsync()),
  ask: async () => {
    // Android asks nobody anything until the app has a channel.
    if (PLATFORM === 'android')
      for (const kind of PHONE_ALERT_KINDS)
        await Notifications.setNotificationChannelAsync(kind, {
          name: CHANNELS[kind],
          importance: Notifications.AndroidImportance.DEFAULT,
        });
    return mayOf(
      await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowSound: true, allowBadge: false },
      }),
    );
  },
  address: async () =>
    String((await Notifications.getDevicePushTokenAsync()).data),
  moved: (heard) => {
    const listening = Notifications.addPushTokenListener(({ data }) =>
      heard(String(data)),
    );
    return () => listening.remove();
  },
};
