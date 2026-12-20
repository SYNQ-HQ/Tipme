import type { PublicApiScope } from '@tipme/contracts';

// The words a person reads for each permission an app asks for (public API step 8, board A6 and A5,
// artifact WuaZC9HXBo6ezBisVDKGG3 #/apps, approved 20 Dec 2026): plain words on the consent screen
// and in Settings → Connected apps; the API's names only for developers. Relative imports only.

export interface ScopeWords {
  title: string;
  detail: string;
  /** Private to the person (a lock, and "Private" on the consent screen). */
  private: boolean;
}

export const SCOPE_WORDS: Record<PublicApiScope, ScopeWords> = {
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

/** What no app can ever do (board NEVER), on the consent screen and in Connected apps. */
export const APP_NEVER =
  'It can never move money, withdraw, change your bank, page or settings, or see a supporter’s email or phone number.';

/**
 * An app's uploaded logo, served by the API (`/v1/app-logos/<uuid>.webp`; fix round 1), or null when
 * it has none (the tile shows the name's letter). Anything but a logo id is ignored.
 */
export function appLogoSrc(id: string | null | undefined): string | null {
  return id && LOGO_ID.test(id)
    ? `${process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:4000'}/v1/app-logos/${id}.webp`
    : null;
}

/** The same as the API's APP_LOGO_ID_PATTERN (a uuid). */
const LOGO_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** "Example Books’ privacy policy", "Ledger’s privacy policy" (board A6), as the API's possessive(). */
export const possessive = (name: string): string =>
  /s$/i.test(name.trim()) ? `${name.trim()}’` : `${name.trim()}’s`;

/** An app's first letter, for its tile when it has no logo. */
export function appLetter(name: string): string {
  const first = [...name.trim()][0];
  return first ? first.toLocaleUpperCase('en') : '?';
}

/** A website without its scheme, as the board shows it ("books.example.com"). */
export function siteLabel(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    return `${parsed.host}${path}`;
  } catch {
    return url;
  }
}
