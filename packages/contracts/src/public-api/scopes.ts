/** What a key (or, later, an app's token) may do. One list for keys and OAuth (spec "Keys"). */
export const PUBLIC_API_SCOPES = [
  'pages:read',
  'checkouts:write',
  'tips:read',
  // Messages are private to the recipient, so reading them is its own scope.
  'tips.messages:read',
  'balance:read',
  'payouts:read',
  'events:read',
] as const;
export type PublicApiScope = (typeof PUBLIC_API_SCOPES)[number];

/** Publishable (browser) keys may only read a public tip page and create a checkout. */
export const PUBLISHABLE_SCOPES = [
  'pages:read',
  'checkouts:write',
] as const satisfies readonly PublicApiScope[];

export const isPublicApiScope = (value: string): value is PublicApiScope =>
  (PUBLIC_API_SCOPES as readonly string[]).includes(value);
