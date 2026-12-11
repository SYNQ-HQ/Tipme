// The home page's fixed words and numbers, ported from the approved prototype. Prices are for
// display only (naira, whole units): the real prices live in the admin settings and the API.
// Voice: short, warm, plain; no exclamation marks outside the example notes.

export const PRICES = {
  free: { now: 0 },
  pro: { now: 3000, was: 5000 },
  business: { now: 5000, was: 10000 },
} as const;

export const WITHDRAWAL_LINE = 'Withdrawals usually within about 30 minutes';

/** Whole naira with thousands separators: 5000 becomes "₦5,000". */
export function naira(n: number): string {
  return `₦${n.toLocaleString('en-US')}`;
}

/** Where the business buttons go: the sign-up fork when business sign-up is on, else the info page. */
export function businessHref(signupOn: boolean): string {
  return signupOn ? '/sign-up?for=business' : '/for-businesses';
}

/** The statement, word by word. The server renders every word; the driver lights them on scroll. */
export const STATEMENT_WORDS: { text: string; hl?: boolean }[] = [
  { text: 'They' },
  { text: 'made' },
  { text: 'your' },
  { text: 'day.' },
  { text: 'Tell' },
  { text: 'them' },
  { text: 'in' },
  { text: 'two' },
  { text: 'taps.', hl: true },
];

/** `items` is the bullet list some answers carry after the lead-in sentence. */
export interface FaqItem {
  q: string;
  a: string;
  items?: string[];
}

export const FAQ: FaqItem[] = [
  {
    q: 'Do the people tipping me need an account?',
    a: 'No. They tip from their phone as a guest, with no app and no sign-up. If they like it, they can create an account and get their own tip page.',
  },
  {
    q: 'How much does TipMe keep?',
    a: '5% of each tip on Free, or 3% on Pro. That covers payment processing. You receive the rest.',
  },
  {
    q: 'What’s the smallest tip?',
    a: '₦2,000 on Free. Pro creators can set their own minimum.',
  },
  {
    q: 'Which currencies can people tip in?',
    a: 'Naira, US dollars, euros and pounds, so supporters can tip in the currency they already have.',
  },
  {
    q: 'How fast are withdrawals?',
    a: 'Most withdrawals reach your bank within about 30 minutes. Sometimes we need to confirm who you are first. These identity checks (also called KYC) keep your money going to you and no one else.',
  },
  {
    q: 'Can people tip anonymously, and leave a note?',
    a: 'Yes to both. Adding a name is optional, and notes are sent privately with the tip.',
  },
  {
    q: 'What do I get with Pro?',
    a: 'Pro is now ₦3,000 a month, down from ₦5,000. You get a lower fee of 3% per tip, plus:',
    items: [
      'Set your own minimum tip',
      'More ways to customise your tip page',
      'Arrange your page like a link-in-bio',
      'Lots of QR code styles',
      'More charts and insights on your tips',
      'Early access to new features',
    ],
  },
  {
    q: 'How much is a business account?',
    a: 'Business is now ₦5,000 a month, down from ₦10,000. It covers your branches, a QR code for each place, and tip pages for your staff. Each staff member can have their own tip page and QR code, and tips can be split across your staff.',
  },
];

/** The special-date chip lines (shown by CSS on html[data-special], so the server never guesses a date). */
export const SPECIAL_CHIPS = {
  festive: 'Festive season · Thank the people who made your year',
  valentine: 'Valentine’s Day · Send a little love',
  independence: 'Happy Independence Day, Nigeria',
} as const;
