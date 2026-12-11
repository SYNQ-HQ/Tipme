// The home page's fixed words and numbers, ported from the approved prototype. Prices are for
// display only (naira, whole units): the real prices live in the admin settings and the API.
// Voice: short, warm, plain; no exclamation marks outside the example notes.

export const PRICES = {
  free: { now: 0 },
  pro: { now: 3000, was: 5000 },
  business: { now: 5000, was: 10000 },
} as const;

export const WITHDRAWAL_LINE = 'Withdrawals usually instant';

/** The discount from `was` to `now`, as a whole percent (5000 to 3000 is 40). */
export function percentOff(was: number, now: number): number {
  return was > 0 ? Math.round(((was - now) / was) * 100) : 0;
}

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

import {
  DEFAULT_PLAN_FEE_PERCENTS,
  type PlanFeePercents,
} from '../fee-share.ts';

/** `items` is the bullet list some answers carry after the lead-in sentence. */
export interface FaqItem {
  q: string;
  a: string;
  items?: string[];
}

/** The questions, with the fee lines written from the plan rates (staff can change them). */
export function faqFor(fees: PlanFeePercents): FaqItem[] {
  return [
    {
      q: 'Do the people tipping me need an account?',
      a: 'No. They tip from their phone as a guest, with no app and no sign-up. If they like it, they can create an account and get their own tip page.',
    },
    {
      q: 'How much does TipMe keep?',
      a: `${fees.freePercent}% of each tip on Free, or ${fees.proPercent}% on Pro. That covers payment processing. You receive the rest.`,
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
      a: 'Your first withdrawal can take up to 30 minutes while we confirm who you are. After that, withdrawals are usually instant. These identity checks (also called KYC) keep your money going to you and no one else.',
    },
    {
      q: 'Can people tip anonymously, and leave a note?',
      a: 'Yes to both. Adding a name is optional, and notes are sent privately with the tip.',
    },
    {
      q: 'What do I get with Pro?',
      a: `Pro is now ${naira(PRICES.pro.now)} a month, down ${percentOff(PRICES.pro.was, PRICES.pro.now)}% from ${naira(PRICES.pro.was)}. You get a lower fee of ${fees.proPercent}% per tip, plus:`,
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
      a: `Business is now ${naira(PRICES.business.now)} a month, down ${percentOff(PRICES.business.was, PRICES.business.now)}% from ${naira(PRICES.business.was)}. It covers your branches, a QR code for each place, and tip pages for your staff. Each staff member can have their own tip page and QR code, and tips can be split across your staff.`,
    },
  ];
}

/** The questions at the starting rates (tests, and the moment before live rates are read). */
export const FAQ: FaqItem[] = faqFor(DEFAULT_PLAN_FEE_PERCENTS);

/** The special-date chip lines (shown by CSS on html[data-special], so the server never guesses a date). */
export const SPECIAL_CHIPS = {
  festive: 'Festive season · Thank the people who made your year',
  valentine: 'Valentine’s Day · Send a little love',
  independence: 'Happy Independence Day, Nigeria',
} as const;

/** An example tip note on the ticker: amount, words, and the card colour ('' plain, k ink, p purple). */
export type TickerNote = [amount: string, text: string, tone: '' | 'k' | 'p'];

export const DAY_NOTES: TickerNote[] = [
  ['₦2,000', 'Cleanest fade in town', ''],
  ['$10', 'Thanks for fixing my hair before the interview', 'k'],
  ['€15', 'Lunch was perfect', 'p'],
  ['£5', 'Great service today', ''],
  ['₦5,000', 'God bless you', 'k'],
  ['$20', 'Loved your tutorial', ''],
  ['₦10,000', 'Best jollof in Uyo', 'p'],
];

export const NIGHT_NOTES: TickerNote[] = [
  ['₦5,000', 'Great set tonight!', ''],
  ['$10', 'Your stream made my week', 'k'],
  ['€15', 'Play that one again', 'p'],
  ['£5', 'Best bartender in Lagos', ''],
  ['₦2,000', 'Thanks for the ride home', 'k'],
  ['$20', 'Keep creating', ''],
  ['₦10,000', 'You carried the whole night', 'p'],
];

/** Special-date ticker notes, and the word the caption uses ("Example notes for the festive season"). */
export const SPECIAL_NOTES: Record<
  'festive' | 'valentine' | 'independence',
  { caption: string; notes: TickerNote[] }
> = {
  festive: {
    caption: 'festive season',
    notes: [
      ['₦5,000', 'Merry Christmas!', ''],
      ['$20', 'Thank you for this year', 'k'],
      ['€15', 'Happy new year!', 'p'],
      ['₦10,000', 'For the December sets', ''],
      ['£5', 'Season’s greetings', 'k'],
      ['₦2,000', 'Best barber of 2026', 'p'],
    ],
  },
  valentine: {
    caption: 'day',
    notes: [
      ['₦5,000', 'Happy Valentine’s!', ''],
      ['$10', 'You make my week', 'k'],
      ['€15', 'Sending love', 'p'],
      ['₦2,000', 'Thank you for the flowers', ''],
    ],
  },
  independence: {
    caption: 'day',
    notes: [
      ['₦5,000', 'Happy Independence Day!', ''],
      ['₦10,000', 'Proudly Nigerian talent', 'k'],
      ['$20', 'Greetings from the diaspora', 'p'],
      ['₦2,000', 'Naija no dey carry last', ''],
    ],
  },
};

/** The live-tips card's tip feed: [amount, who]. */
export const FEED: [string, string][] = [
  ['₦5,000', 'From a guest'],
  ['$10', 'From London'],
  ['€15', 'From Berlin'],
  ['£5', 'From Manchester'],
  ['₦2,000', 'From Chidi'],
  ['$20', 'From New York'],
  ['₦10,000', 'Anonymous'],
];

/** The live-tips supporter note, by special date. */
export const FEED_NOTES: Record<
  'default' | 'festive' | 'valentine' | 'independence',
  string[]
> = {
  default: [
    'Your stream made my week.',
    'Great set tonight!',
    'Cleanest fade in town.',
    'Thank you for the service.',
    'Keep creating.',
  ],
  festive: [
    'Merry Christmas! Thank you for this year.',
    'Happy new year to my favourite barber.',
    'Thanks for the festive set!',
  ],
  valentine: [
    'Happy Valentine’s! You make my week.',
    'Sending love, and a little tip.',
  ],
  independence: ['Happy Independence Day!', 'Proudly tipping Nigerian talent.'],
};

/** The play section's note stack: [note, who, what for, when]. */
export const STACK_NOTES: [string, string, string, string][] = [
  ['Great set tonight!', 'A guest', 'For the music', 'just now'],
  ['Cleanest fade in town.', 'Chidi', 'For the haircut', '2 min ago'],
  ['Your stream made my week.', 'Anonymous', 'For the stream', '1 h ago'],
];

/** The preset chip amounts on the phone mock, by the symbol of the amount it is showing. */
export const NAIRA_CHIPS: [string, string, string] = [
  '₦2,000',
  '₦5,000',
  '₦10,000',
];
export const PHONE_CHIPS: Record<string, [string, string, string]> = {
  '₦': NAIRA_CHIPS,
  $: ['$5', '$10', '$20'],
  '€': ['€5', '€10', '€20'],
  '£': ['£5', '£10', '£20'],
};

/** How it works: the two tabs' three steps each. */
export const HOW_STEPS = {
  get: [
    [
      'Make it yours',
      'Claim your handle, add your face and choose your page’s look.',
    ],
    [
      'Share it anywhere',
      'Put your QR on the counter, or your link in your bio.',
    ],
    ['Get your tips', 'See every tip and note, then withdraw to your bank.'],
  ],
  give: [
    [
      'Scan or tap',
      'Scan their QR code or open their link. No app, no account.',
    ],
    [
      'Choose an amount',
      'Add a note if you like. You pay exactly the amount you choose.',
    ],
    [
      'Send your tip',
      'Confirm on our payment partner’s page. They get your tip and your note.',
    ],
  ],
} as const;
