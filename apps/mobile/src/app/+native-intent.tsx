import { WEB_ORIGIN } from '~/native/config';
import { whereTo } from '~/native/links';

/**
 * A link that opened the app: a usetipme.xyz page the app has goes to its screen. An invitation's code
 * is in the part after `#`, which must never be written into an address, so it is kept for this visit as
 * the website keeps it (lib/business/join-link.ts).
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
  if (hash?.startsWith('join=')) location.hash = `#${hash}`;
  const to = whereTo(address, WEB_ORIGIN);
  return to.kind === 'screen' ? to.to : '/';
}
