import { WEB_ORIGIN } from '~/native/config';
import { openedHere, ownTab } from '~/native/go';
import { openedWith, whereTo } from '~/native/links';

/**
 * A link that opened the app: a usetipme.xyz page the app has goes to its screen, in the tab that page belongs
 * to. Nothing out: it is open already. The code of an invitation or a name kept for someone is in the part after
 * `#`, which must never be written into an address, so it stays in `location.hash`, where the website's own files
 * look for it.
 */
export function redirectSystemPath({
  path,
  initial,
}: {
  path: string;
  initial: boolean;
}): string {
  const link = openedWith(path, initial);
  const own = link.startsWith('http')
    ? link
    : `/${link.replace(/^[a-z]+:\/\//i, '').replace(/^\/+/, '')}`;
  const [address = own, hash] = own.split('#');
  if (hash && /^(join|claim)=/.test(hash)) {
    location.hash = `#${hash}`;
    // The screen may be open already, on an earlier link's code.
    window.dispatchEvent(new Event('hashchange'));
  }
  const found = whereTo(address, WEB_ORIGIN);
  const to = ownTab(found.kind === 'screen' ? found.to : '/');
  return !initial && openedHere(to) ? '' : to;
}
