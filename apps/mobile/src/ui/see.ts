import * as WebBrowser from 'expo-web-browser';
import { WEB_ORIGIN } from '~/native/config';
import { BRAND } from './theme';

/** A page as others see it, over the app: the website's own, closed with its cross. */
export const seeOnWeb = (path: string) =>
  void WebBrowser.openBrowserAsync(`${WEB_ORIGIN}${path}`, {
    controlsColor: BRAND.purple,
    dismissButtonStyle: 'close',
    presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
  });
