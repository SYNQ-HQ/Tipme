import 'expo-sqlite/localStorage/install';
import * as Clipboard from 'expo-clipboard';
import { WEB_ORIGIN } from './config';
import { installFetch } from './net';
import { installAddress, installClipboard, installWindow } from './window';

installWindow(globalThis as never);
installAddress(globalThis as never, WEB_ORIGIN);
installClipboard(globalThis as never, (text) => Clipboard.setStringAsync(text));
installFetch();
