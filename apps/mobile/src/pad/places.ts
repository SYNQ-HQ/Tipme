import { Platform } from 'react-native';
import { hatHref, type Hat } from '@/lib/hats';
import type { IconName } from '~/ui/icon';

/** One place in the sidebar. */
export interface Place {
  label: string;
  icon: IconName;
  href: string;
  /** The first page of the tab it is in. */
  tab: string;
  /** The addresses that are this place's. */
  at: RegExp;
}
export interface Places {
  /** Also in the bar at the top of an upright iPad. */
  main: readonly Place[];
  more: readonly Place[];
  find: Place | null;
}

const ME = '/dashboard/(tabs)';
/** As the bar at the bottom of a phone says it. */
export const QR = Platform.OS === 'android' ? 'My QR' : 'QR';
const place = (
  label: string,
  icon: IconName,
  href: string,
  tab: string,
  at: RegExp,
): Place => ({ label, icon, href, tab, at });

/** The person's own places. `developers`: they may see the developer pages. */
export const own = (developers: boolean): Places => ({
  main: [
    place(
      'Home',
      'home',
      '/dashboard',
      `${ME}/(home)`,
      /^\/dashboard(\/(withdrawals|notifications)(\/.*)?)?$/,
    ),
    place(
      'Tips',
      'tips',
      '/dashboard/tips',
      `${ME}/(tips)/tips`,
      /\/tips(\/|$)/,
    ),
    place(QR, 'qr', '/dashboard/qr', `${ME}/(qr)/qr`, /\/qr$/),
    place(
      'Page',
      'page',
      '/dashboard/page',
      `${ME}/(page)/page`,
      /\/page(\/|$)/,
    ),
  ],
  more: [
    place(
      'Earnings',
      'earn',
      '/dashboard/earnings',
      `${ME}/(home)`,
      /\/(earnings|reports)(\/|$)/,
    ),
    place(
      'Campaigns',
      'flag',
      '/dashboard/campaigns',
      `${ME}/(qr)/qr`,
      /\/campaigns(\/|$)/,
    ),
    place(
      'Print',
      'print',
      '/dashboard/qr/print',
      `${ME}/(qr)/qr`,
      /\/qr\/print$/,
    ),
    ...(developers
      ? [
          place(
            'Tip button',
            'camp',
            '/dashboard/developers/button',
            `${ME}/(qr)/qr`,
            /\/developers\/button$/,
          ),
          place(
            'Developers',
            'code',
            '/dashboard/developers',
            `${ME}/(qr)/qr`,
            /\/developers(\/(?!button$)|$)/,
          ),
        ]
      : []),
  ],
  find: place(
    'Search',
    'search',
    '/dashboard/find',
    `${ME}/(find)/find`,
    /\/find$/,
  ),
});

const BUSINESS = '/dashboard/business';
/** A business's places. `money`: what it has withdrawn is theirs to see too. */
export const business = (money: boolean): Places => ({
  main: [
    place('Home', 'home', BUSINESS, `${BUSINESS}/(tabs)/(home)`, /\/business$/),
    place(
      'Team',
      'person',
      `${BUSINESS}/team`,
      `${BUSINESS}/(tabs)/(team)/team`,
      /\/business\/team(\/|$)/,
    ),
    place(
      'Codes',
      'qr',
      `${BUSINESS}/codes`,
      `${BUSINESS}/(tabs)/(codes)/codes`,
      /\/business\/codes(\/|$)/,
    ),
    place(
      'Details',
      'shop',
      `${BUSINESS}/details`,
      `${BUSINESS}/(tabs)/(details)/details`,
      /\/business\/details(\/|$)/,
    ),
  ],
  more: [
    place(
      'Given',
      'earn',
      `${BUSINESS}/week`,
      `${BUSINESS}/(tabs)/(home)`,
      /\/business\/week$/,
    ),
    place(
      'From customers',
      'quote',
      `${BUSINESS}/customers`,
      `${BUSINESS}/(tabs)/(home)`,
      /\/business\/customers$/,
    ),
    ...(money
      ? [
          place(
            'Withdrawals',
            'bank',
            `${BUSINESS}/withdrawals`,
            `${BUSINESS}/(tabs)/(home)`,
            /\/business\/withdrawals(\/|$)/,
          ),
        ]
      : []),
  ],
  find: null,
});

const GIVING = '/dashboard/giving';
type Has = (
  part: 'codes' | 'people' | 'reports' | 'money' | 'log' | 'given',
) => boolean;
/** An organisation's places: only what this person may see. */
export const giving = (has: Has, page: boolean): Places => ({
  main: [
    place('Home', 'home', GIVING, `${GIVING}/(tabs)/(home)`, /\/giving$/),
    place(
      'Gifts',
      'tips',
      `${GIVING}/gifts`,
      `${GIVING}/(tabs)/(gifts)/gifts`,
      /\/giving\/gifts(\/|$)/,
    ),
    ...(has('codes')
      ? [
          place(
            'Codes',
            'qr',
            `${GIVING}/codes`,
            `${GIVING}/(tabs)/(codes)/codes`,
            /\/giving\/codes(\/|$)/,
          ),
        ]
      : []),
    ...(page
      ? [
          place(
            'Page',
            'page',
            `${GIVING}/page`,
            `${GIVING}/(tabs)/(page)/page`,
            /\/giving\/page(\/|$)/,
          ),
        ]
      : []),
  ],
  more: (
    [
      ['given', 'Given', 'earn'],
      ['people', 'People', 'user2'],
      ['reports', 'Reports', 'doc'],
      ['money', 'Money so far', 'bank'],
      ['log', 'What changed', 'clock'],
    ] as const
  )
    .filter(([part]) => has(part))
    .map(([part, label, icon]) =>
      place(
        label,
        icon,
        `${GIVING}/${part}`,
        `${GIVING}/(tabs)/(home)`,
        new RegExp(`/giving/${part}(/|$)`),
      ),
    ),
  find: place(
    'Search',
    'search',
    `${GIVING}/find`,
    `${GIVING}/(tabs)/(find)/find`,
    /\/giving\/find$/,
  ),
});

const NEVER = /(?!)/;
/** What a login with no page of its own has instead: every business and organisation it helps run. */
export const run = (hats: readonly Hat[]): Places => ({
  main: hats.flatMap((hat) => {
    if (hat.kind === 'page' || hat.kind === 'work') return [];
    const href = hatHref(hat);
    // Each has a frame of its own: none of them is ever the open one here.
    return place(
      hat.name,
      hat.kind === 'giving' ? 'tips' : 'shop',
      href,
      href,
      NEVER,
    );
  }),
  more: [],
  find: null,
});

/** Every place there is. */
export const all = ({ main, more, find }: Places): Place[] => [
  ...main,
  ...more,
  ...(find ? [find] : []),
];
/** The tab a page is in, by the parts of its route: `(home)`. */
export const tabOf = (segments: readonly string[]): string | null =>
  segments.findLast((one) => /^\((?!tabs\))/.test(one)) ?? null;
/**
 * The place an address is in. A page can be opened in more than one tab, a tip from Home or from Search: then
 * it is where it was opened from.
 */
export function placeAt(
  places: Places,
  path: string,
  tab: string | null = null,
): Place | null {
  const own = all(places).find((one) => one.at.test(path)) ?? null;
  if (!own || !tab || own.tab.includes(tab)) return own;
  const from = [...places.main, ...(places.find ? [places.find] : [])];
  return from.find((one) => one.tab.includes(tab)) ?? own;
}

/** The pages the sidebar leads to that are not the first of their tab, by their names in it. */
const PLACE_PAGES =
  /^(earnings|campaigns\/index|qr\/print|developers\/(index|button)|week|customers|given|people\/index|reports|money\/index|log)$/;
export const isPlacePage = (name: string | undefined): boolean =>
  name !== undefined && PLACE_PAGES.test(name);
