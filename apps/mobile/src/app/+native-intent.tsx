import { WEB_ORIGIN } from '~/native/config';
import { whereTo } from '~/native/links';

/**
 * A link that opened the app: a usetipme.xyz page the app has goes to its screen. The code of
 * an invitation or a name kept for someone is in the part after `#`, which must never be written into an
 * address, so it stays in `location.hash`, where the website's own files look for it.
 */
export function redirectSystemPath({
  path,
}: {
  path: string;
  initial: boolean;
}): string {
  const own = path.startsWith('http')
    ? path
    : `/${path.replace(/^[a-z]+:\/\//i, '').replace(/^\/+/, '')}`;
  const [address = own, hash] = own.split('#');
  if (hash && /^(join|claim)=/.test(hash)) {
    location.hash = `#${hash}`;
    // The screen may be open already, on an earlier link's code.
    window.dispatchEvent(new Event('hashchange'));
  }
  const to = whereTo(address, WEB_ORIGIN);
  return to.kind === 'screen' ? to.to : '/';
}
