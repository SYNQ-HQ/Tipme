// The developer dashboard's addresses (public API step 6b; boards D1–D5, artifact
// WuaZC9HXBo6ezBisVDKGG3 #/developers). Relative imports only: node --test reads this file.

export const DEVELOPERS = '/dashboard/developers';

export const developerHref = {
  home: DEVELOPERS,
  keys: `${DEVELOPERS}/keys`,
  webhooks: `${DEVELOPERS}/webhooks`,
  /** An endpoint's own page: the Webhooks page with its id (one client page, no dynamic segment). */
  endpoint: (id: string) =>
    `${DEVELOPERS}/webhooks?id=${encodeURIComponent(id)}`,
  log: `${DEVELOPERS}/log`,
  usage: `${DEVELOPERS}/usage`,
  /** Button & links (public API step 7, board B1). */
  button: `${DEVELOPERS}/button`,
  /** Connect with TipMe (public API step 8, boards A1–A4). */
  apps: `${DEVELOPERS}/apps`,
  newApp: `${DEVELOPERS}/apps/new`,
  /** One app's page; a tab other than Settings as ?tab=. */
  app: (clientId: string, tab?: 'credentials' | 'review' | 'earnings') =>
    `${DEVELOPERS}/apps/${encodeURIComponent(clientId)}${tab ? `?tab=${tab}` : ''}`,
} as const;

/** One of the Developers screens (or the endpoint page under Webhooks). */
export const isDevelopersPath = (pathname: string) =>
  pathname === DEVELOPERS ||
  pathname === `${DEVELOPERS}/` ||
  pathname.startsWith(`${DEVELOPERS}/`);
