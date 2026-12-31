import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';
import { WEB_ORIGIN } from './config';
import { go, type Goes } from '~/native/go';

/**
 * The link that opened the app. The router waits 150 milliseconds for it on Android and then opens Home, and a
 * phone busy with starting the app is slower than that. Android's own note of the last link is there at once; it
 * outlives the screens, so it is thrown away once followed.
 */
export function openedWith(path: string, initial: boolean): string {
  if (Platform.OS !== 'android') return path;
  const link = Linking.getLinkingURL();
  Linking.clearInitialURL();
  return (initial && link) || path;
}

/** Where a link leads: a screen of the app, the website in a sheet, or another app (mail, phone). */
export function whereTo(
  href: string,
  webOrigin = WEB_ORIGIN,
): { kind: 'screen' | 'web' | 'app'; to: string } {
  // The website answers with and without www.
  const other = webOrigin.includes('//www.')
    ? webOrigin.replace('//www.', '//')
    : webOrigin.replace('//', '//www.');
  const origin = [webOrigin, other].find((one) => href.startsWith(`${one}/`));
  const own = origin ? href.slice(origin.length) : href;
  if (/^(mailto|tel|sms|whatsapp):/i.test(own)) return { kind: 'app', to: own };
  if (/^https?:/i.test(own)) return { kind: 'web', to: own };
  if (/^\/(dashboard|sign-in|sign-up|recover|start)([/?#]|$)/.test(own)) {
    // `/dashboard/settings#get-paid` is a part of a page on the web and its own screen here.
    const [path = own, part] = own.split('#');
    if (path === '/dashboard/settings' && part)
      return { kind: 'screen', to: `/dashboard/settings/${part}` };
    return {
      kind: 'screen',
      to: part ? `${path}${path.includes('?') ? '&' : '?'}part=${part}` : path,
    };
  }
  // The admin area, people's pages, legal pages and giving pages stay on the web.
  return { kind: 'web', to: `${webOrigin}${own}` };
}

export function followHref(
  router: Goes,
  href: string,
  how: 'push' | 'replace' = 'push',
): void {
  const { kind, to } = whereTo(href);
  if (kind === 'screen') go(router, to, how);
  else if (kind === 'web')
    void WebBrowser.openBrowserAsync(to, { controlsColor: '#7a32f9' });
  else void Linking.openURL(to).catch(() => undefined);
}
