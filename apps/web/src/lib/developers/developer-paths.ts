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
} as const;

/** One of the five Developers screens (or the endpoint page under Webhooks). */
export const isDevelopersPath = (pathname: string) =>
  pathname === DEVELOPERS ||
  pathname === `${DEVELOPERS}/` ||
  pathname.startsWith(`${DEVELOPERS}/`);
