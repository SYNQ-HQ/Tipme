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

/**
 * Each scope in plain words, for the person asked (the consent screen, Settings → Connected apps; board
 * A6). `private` scopes carry a lock: messages are the recipient's own.
 */
export const SCOPE_WORDS: Record<
  PublicApiScope,
  { title: string; detail: string; private: boolean }
> = {
  'pages:read': {
    title: 'See your public tip page',
    detail:
      'Your name, photo and tip amounts: what anyone can see on your page.',
    private: false,
  },
  'checkouts:write': {
    title: 'Send people to tip you',
    detail:
      'Start tips to you on TipMe’s own page. People always pay on TipMe, never inside the app.',
    private: false,
  },
  'tips:read': {
    title: 'See your tips',
    detail: 'Amounts, fees, times, and the name a supporter typed, if any.',
    private: false,
  },
  'tips.messages:read': {
    title: 'Read the messages with your tips',
    detail: 'The notes supporters leave for you. These are private.',
    private: true,
  },
  'balance:read': {
    title: 'See your balance',
    detail: 'What’s ready to withdraw, waiting and held.',
    private: false,
  },
  'payouts:read': {
    title: 'See your withdrawals',
    detail: 'Past and pending withdrawals, without your bank details.',
    private: false,
  },
  'events:read': {
    title: 'See your recent activity',
    detail: 'The last 30 days of tips and withdrawals, as events.',
    private: false,
  },
};

/** The board's promise under every consent screen and Connected apps list. */
export const OAUTH_NEVER_WORDS =
  'It can never move money, withdraw, change your bank, page or settings, or see a supporter’s email or phone number.';

export const isPublicApiScope = (value: string): value is PublicApiScope =>
  (PUBLIC_API_SCOPES as readonly string[]).includes(value);
