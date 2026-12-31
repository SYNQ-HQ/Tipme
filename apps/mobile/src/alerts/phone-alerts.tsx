import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import type { PhoneAlertData } from '@tipme/contracts';
import { go, ownTab } from '~/native/go';
import { whereTo } from '~/native/links';
import { listen, look } from './alerts';

/** What came with it. Anything could have been sent, so nothing in it is taken for granted. */
const sentWith = (notification: Notifications.Notification) =>
  (notification.request.content.data ?? {}) as Partial<
    Record<keyof PhoneAlertData, unknown>
  >;

/** With the app open, a tip has its own moment on screen (shell/arrivals.tsx); the rest are shown. */
const WHILE_OPEN: Notifications.NotificationHandler = {
  handleNotification: async (notification) => {
    const shown = sentWith(notification).kind !== 'tips';
    return {
      shouldShowBanner: shown,
      shouldShowList: shown,
      shouldPlaySound: false,
      shouldSetBadge: false,
    };
  },
};

/** Keeps this phone's notifications in step while someone is signed in, and opens what a tap was about. */
export function PhoneAlerts() {
  const router = useRouter();
  useEffect(() => {
    Notifications.setNotificationHandler(WHILE_OPEN);
    const stop = listen();
    void look();
    const watch = AppState.addEventListener('change', (state) => {
      if (state === 'active') void look();
    });
    return () => {
      stop();
      watch.remove();
    };
  }, []);

  const tapped = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!tapped) return;
    Notifications.clearLastNotificationResponse();
    const { href } = sentWith(tapped.notification);
    if (typeof href !== 'string' || !href.startsWith('/dashboard')) return;
    const { kind, to } = whereTo(href);
    if (kind === 'screen') go(router, ownTab(to), 'push');
  }, [tapped, router]);
  return null;
}
