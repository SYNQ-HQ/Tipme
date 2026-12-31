import 'expo-sqlite/localStorage/install';
import * as Clipboard from 'expo-clipboard';
import * as Crypto from 'expo-crypto';
import { AccessibilityInfo } from 'react-native';
import { API_ORIGIN, WEB_ORIGIN } from './config';
import { fillGaps } from './gaps';
import { openOutside } from './leave';
import { installFetch } from './net';
import { isOnline, watchNetwork } from './online';
import { letPicturesIn } from './picture-cookies';
import { installAddress, installClipboard, installWindow } from './window';

let lessMotion = false;
void AccessibilityInfo.isReduceMotionEnabled().then((on) => (lessMotion = on));
AccessibilityInfo.addEventListener(
  'reduceMotionChanged',
  (on) => (lessMotion = on),
);

installWindow(globalThis as never);
fillGaps(globalThis as never, {
  randomUUID: Crypto.randomUUID,
  getRandomValues: Crypto.getRandomValues as never,
  digest: Crypto.digest as never,
  online: isOnline,
  language: Intl.DateTimeFormat().resolvedOptions().locale,
  lessMotion: () => lessMotion,
});
installAddress(globalThis as never, WEB_ORIGIN, (url) => void openOutside(url));
installClipboard(globalThis as never, (text) => Clipboard.setStringAsync(text));
installFetch();
letPicturesIn(API_ORIGIN);
watchNetwork();
