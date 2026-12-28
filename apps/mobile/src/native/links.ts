import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { WEB_ORIGIN } from './config';

type Router = { push: (href: never) => void; replace: (href: never) => void };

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
  router: Router,
  href: string,
  how: 'push' | 'replace' = 'push',
): void {
  const { kind, to } = whereTo(href);
  if (kind === 'screen') router[how](to as never);
  else if (kind === 'web')
    void WebBrowser.openBrowserAsync(to, { controlsColor: '#7a32f9' });
  else void Linking.openURL(to).catch(() => undefined);
}
