import type { ApiKeyMode } from '@tipme/contracts';
import { DEVELOPERS } from '@/lib/developers/developer-paths';

// The iPhone's own addresses in Developers; the rest are the website's (developer-paths).

const id = encodeURIComponent;
export const devPlace = {
  key: (key: string) => `${DEVELOPERS}/keys/${id(key)}`,
  /** One message a webhook was sent. */
  sent: (hook: string, sent: string) =>
    `${DEVELOPERS}/sent/${id(sent)}?hook=${id(hook)}`,
  /** One call. */
  call: (request: string) => `${DEVELOPERS}/log/${id(request)}`,
  plans: `${DEVELOPERS}/usage/plans`,
  /** What one app is set to, what TipMe says about it, or what it earned. */
  app: (
    app: string,
    tab: 'fee' | 'ask' | 'credentials' | 'review' | 'earnings',
  ) => `${DEVELOPERS}/apps/${id(app)}?tab=${tab}`,
  fees: (app: string) => `${DEVELOPERS}/apps/${id(app)}?tab=earnings&view=fees`,
  step: (step: 'call' | 'payment') => `${DEVELOPERS}/step/${step}`,
} as const;

/** What is made or changed, in a sheet over the tabs. */
export const devSheet = {
  key: (mode: ApiKeyMode) => `/dashboard/dev/key?mode=${mode}`,
  replace: (key: string) => `/dashboard/dev/replace?key=${id(key)}`,
  webhook: (mode: ApiKeyMode) => `/dashboard/dev/webhook?mode=${mode}`,
  change: (hook: string) => `/dashboard/dev/webhook?id=${id(hook)}`,
  signing: (hook: string) => `/dashboard/dev/signing?id=${id(hook)}`,
  app: '/dashboard/dev/app',
  details: (app: string) => `/dashboard/dev/app?id=${id(app)}`,
  secret: (app: string) => `/dashboard/dev/secret?app=${id(app)}`,
  withdraw: (app: string) => `/dashboard/dev/withdraw?app=${id(app)}`,
} as const;

/**
 * On an iPad, the row of Developers' own list an address is in: null for the list itself, undefined for what is
 * no part of it. The tip button is a place in the sidebar.
 */
export function devRow(path: string): string | null | undefined {
  if (path !== DEVELOPERS && !path.startsWith(`${DEVELOPERS}/`))
    return undefined;
  const [part, one] = path.slice(DEVELOPERS.length + 1).split('/');
  if (part === 'button') return undefined;
  if (part === 'step') return one ?? null;
  return part === 'sent' ? 'webhooks' : part || null;
}
