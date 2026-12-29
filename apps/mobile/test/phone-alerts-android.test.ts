import * as Notifications from 'expo-notifications';
import { PHONE_ALERT_KINDS } from '@tipme/contracts';
import { phone } from '~/alerts/phone';

jest.mock('~/alerts/phone', () => jest.requireActual('~/alerts/phone'));
jest.mock('react-native', () => ({
  Platform: { OS: 'android', select: (of: { android: unknown }) => of.android },
}));
const calls: string[] = [];
jest.mock('expo-notifications', () => ({
  setNotificationChannelAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  AndroidImportance: { DEFAULT: 5 },
}));
const native = jest.mocked(Notifications);

test('Android has a channel for each kind before it is asked, or it never asks', async () => {
  native.setNotificationChannelAsync.mockImplementation(async (id) => {
    calls.push(id);
    return null;
  });
  native.requestPermissionsAsync.mockImplementation(async () => {
    calls.push('ask');
    return { granted: true, canAskAgain: true } as never;
  });
  expect(await phone.ask()).toBe('yes');
  expect(calls).toEqual([...PHONE_ALERT_KINDS, 'ask']);
});
