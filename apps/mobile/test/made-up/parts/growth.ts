import {
  CAMPAIGN_MIN_TIPS,
  PRO_CAMPAIGN_LIMIT,
  PRO_STORE_PRODUCTS,
  SUPPORT_OPEN_LIMIT,
  type CampaignDetail,
  type CampaignPageSettings,
  type MyPro,
  type MyReferrals,
  type MySupportRequest,
  type SupportTopic,
  type WhatsNewEntry,
} from '@tipme/contracts';
import type { MadeUpAnswer, MadeUpPart } from '../answer';
import { PHONE_STORE } from '~/pro/shop';
import recorded from '../data/me.json';
import { setMadeUpPlan } from './me';
import { onRecord } from './tips';

const refuse = (status: number, code: string): MadeUpAnswer => ({
  status,
  error: { code },
});

/* ---------- Campaigns ---------- */

/** One place and what it brought: over the last 30 days for the list, and since it was made. */
interface Place {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  stoppedAt: string | null;
  month: { visits: number; tips: number; netMinor: string };
  visits: number;
  /** From the week it was made: the Monday, the tips, and what was kept of them. */
  weeks: [from: string, tips: number, netMinor: string][];
  page: CampaignPageSettings;
}
const NO_PAGE: CampaignPageSettings = {
  on: false,
  headline: null,
  description: null,
  cover: null,
};
const PLACES: readonly Place[] = [
  {
    id: 'c70a2b91-d93a-40a0-9495-54a2bdf576d0',
    name: 'Bridal fair',
    slug: 'bridal',
    createdAt: '2026-12-12T08:20:00.000Z',
    stoppedAt: null,
    month: { visits: 23, tips: 2, netMinor: '1000000' },
    visits: 23,
    weeks: [
      ['2026-12-07', 1, '500000'],
      ['2026-12-14', 1, '500000'],
      ['2026-12-21', 0, '0'],
      ['2026-12-28', 0, '0'],
    ],
    page: {
      on: true,
      headline: 'Thank you for coming to the fair',
      description:
        'If your trial look made you smile, this is where to say so.',
      cover: { design: 'rising', colour: 'violet' },
    },
  },
  {
    id: 'eff6fba7-6763-4f6e-8957-f6a8fe14bc14',
    name: 'Instagram bio',
    slug: 'instagram',
    createdAt: '2026-11-24T17:05:00.000Z',
    stoppedAt: null,
    month: { visits: 118, tips: 4, netMinor: '1850000' },
    visits: 131,
    weeks: [
      ['2026-11-23', 0, '0'],
      ['2026-11-30', 1, '450000'],
      ['2026-12-07', 0, '0'],
      ['2026-12-14', 3, '1400000'],
      ['2026-12-21', 0, '0'],
      ['2026-12-28', 0, '0'],
    ],
    page: NO_PAGE,
  },
  {
    id: 'd30fe8fa-b546-41c2-b4e4-752d4d7717b9',
    name: 'Salon mirror',
    slug: 'mirror',
    createdAt: '2026-11-09T10:40:00.000Z',
    stoppedAt: null,
    month: { visits: 64, tips: 5, netMinor: '2400000' },
    visits: 142,
    weeks: [
      ['2026-11-09', 0, '0'],
      ['2026-11-16', 4, '1600000'],
      ['2026-11-23', 3, '900000'],
      ['2026-11-30', 0, '0'],
      ['2026-12-07', 3, '1500000'],
      ['2026-12-14', 0, '0'],
      ['2026-12-21', 2, '900000'],
      ['2026-12-28', 0, '0'],
    ],
    page: NO_PAGE,
  },
  {
    id: '5b1f0c3e-2a44-4c52-9d6a-3f1c5f1f7a10',
    name: 'October flyer',
    slug: 'flyer',
    createdAt: '2026-10-05T09:00:00.000Z',
    stoppedAt: '2026-11-08T18:30:00.000Z',
    month: { visits: 2, tips: 0, netMinor: '0' },
    visits: 37,
    weeks: [
      ['2026-10-05', 3, '750000'],
      ['2026-10-12', 0, '0'],
      ['2026-10-19', 1, '200000'],
      ['2026-10-26', 0, '0'],
      ['2026-11-02', 0, '0'],
    ],
    page: NO_PAGE,
  },
];
/** Under 3 tips the API sends neither the count nor the amount. */
const shown = (tips: number, netMinor: string) =>
  tips > 0 && tips < CAMPAIGN_MIN_TIPS
    ? { tips: null, receivedNetMinor: null }
    : { tips, receivedNetMinor: netMinor };
const rowOf = ({ id, name, slug, createdAt, stoppedAt, month }: Place) => ({
  id,
  name,
  slug,
  createdAt,
  stoppedAt,
  visits: month.visits,
  ...shown(month.tips, month.netMinor),
});
const detailOf = (place: Place): CampaignDetail => {
  const tips = place.weeks.reduce((sum, [, count]) => sum + count, 0);
  const net = place.weeks.reduce((sum, [, , kept]) => sum + BigInt(kept), 0n);
  return {
    ...rowOf(place),
    visits: place.visits,
    ...shown(tips, String(net)),
    handle: 'adaeze',
    displayName: 'Adaeze Okon',
    weeks: place.weeks.map(([from, count, kept]) => ({
      from,
      ...shown(count, kept),
    })),
    page: place.page,
    pagesAvailable: true,
  };
};
const listOf = () => {
  const { pageLink, since } = recorded['/v1/me/campaigns'].data;
  // Every recorded tip came through the page's own link: these places brought some of them.
  const elsewhere = PLACES.reduce((sum, { month }) => sum + month.tips, 0);
  const kept = PLACES.reduce(
    (sum, { month }) => sum + BigInt(month.netMinor),
    0n,
  );
  return {
    handle: 'adaeze',
    limit: PRO_CAMPAIGN_LIMIT,
    used: now.places.filter((one) => !one.stoppedAt).length,
    since,
    campaigns: now.places.map(rowOf),
    pageLink: {
      visits: 86,
      ...shown(
        pageLink.tips - elsewhere,
        String(BigInt(pageLink.receivedNetMinor) - kept),
      ),
    },
    pagesAvailable: true,
  };
};
const change = (id: string | undefined, how: (place: Place) => Place) => {
  const place = now.places.find((one) => one.id === id);
  if (!place) return null;
  const next = how(place);
  now.places = now.places.map((one) => (one === place ? next : one));
  return next;
};
const NOT_FOUND = refuse(404, 'NOT_FOUND');

/* ---------- Pro ---------- */

/** Bought on this phone. Ended and bought again as they like: ../shop.ts is the store. */
const STORE_SALES: MyPro['storeSales'] = {
  account: 'demo',
  products: PRO_STORE_PRODUCTS,
};
const PRO: MyPro = {
  ...(recorded['/v1/me/pro'].data as unknown as MyPro),
  source: 'paid',
  current: {
    startsAt: '2026-12-09T11:00:00.000Z',
    endsAt: '2027-01-08T11:00:00.000Z',
    graceEndsAt: '2027-01-08T11:00:00.000Z',
    paidBy: PHONE_STORE === 'apple' ? 'app_store' : 'google_play',
  },
  store: {
    name: PHONE_STORE,
    renews: true,
    paidUntil: '2027-01-08T11:00:00.000Z',
    paymentFailed: false,
  },
  storeSales: STORE_SALES,
};
const ON_FREE: MyPro = {
  ...PRO,
  plan: 'free',
  source: null,
  current: null,
  store: null,
};
const proIs = (on: boolean) => {
  now.pro = on;
  setMadeUpPlan(on ? 'pro' : 'free');
};
/** The pretend store's "cancel", at once so there is something to buy. */
export function endMadeUpPro(): void {
  proIs(false);
  window.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: true }),
  );
}

/* ---------- Referrals, help and what's new ---------- */

const PEOPLE: NonNullable<MyReferrals['people']> = [
  person('tobi.lens', 'first_tip', '2026-12-19', '2026-12-19', '2026-12-23'),
  person(null, 'signed_up', '2026-12-17'),
  person('chefngozi', 'qualified', '2026-12-02', '2026-12-03', '2026-12-05'),
  person('Mainland Barbers', 'page_live', '2026-11-28', '2026-12-01'),
  person('emekaplays', 'qualified', '2026-11-20', '2026-11-20', '2026-11-22'),
];
function person(
  name: string | null,
  stage: 'signed_up' | 'page_live' | 'first_tip' | 'qualified',
  signedUp: string,
  pageLive: string | null = null,
  firstTip: string | null = null,
) {
  const at = (day: string | null) => day && `${day}T12:00:00.000Z`;
  return {
    name,
    kind: name?.includes(' ') ? ('business' as const) : ('person' as const),
    stage,
    signedUpAt: `${signedUp}T12:00:00.000Z`,
    pageLiveAt: at(pageLive),
    firstTipAt: at(firstTip),
    qualifiedAt: stage === 'qualified' ? '2026-12-10T12:00:00.000Z' : null,
  };
}
const REFERRALS: MyReferrals = {
  code: 'ADAEZE',
  codeActive: true,
  link: 'https://usetipme.xyz/r/ADAEZE',
  counts: { signedUp: 5, pageLive: 4, firstTip: 3, qualified: 2 },
  people: PEOPLE,
};
const news = (
  number: number,
  liveOn: string,
  line: string,
  pro = false,
): WhatsNewEntry => ({
  number,
  liveOn,
  line,
  pro,
  liveAt: `${liveOn}T09:00:00.000Z`,
});
const NEWS = [
  news(4, '2026-12-22', 'Give each campaign its own page and cover.', true),
  news(3, '2026-12-22', 'See which place brings your tips, week by week.'),
  news(2, '2026-12-15', 'Print your code as a table tent or a sticker.'),
  news(1, '2026-12-04', 'Set a PIN, so only you can withdraw.'),
];
const ASKED: MySupportRequest = {
  id: 'demo-request-1',
  topic: 'withdrawal',
  createdAt: '2026-12-11T15:20:00.000Z',
  status: 'closed',
  priority: true,
};

const fresh = () => ({
  places: [...PLACES],
  requests: [ASKED],
  pro: true,
});
let now = fresh();

/** Campaigns, codes, Pro, Referrals, Help and What's new: what can be tried is acted out here. */
export const growth: MadeUpPart = {
  reads: {
    '/v1/referrals/me': { data: REFERRALS },
    '/v1/me/whats-new': { data: { entries: NEWS, unseen: 0 } },
    // The designs' pictures are drawn by the server, and there is none here.
    '/v1/me/qr-art': { data: { items: [] } },
  },
  routes: [
    ['GET', /^\/v1\/me\/campaigns$/, () => ({ data: listOf() })],
    [
      'GET',
      /^\/v1\/me\/campaigns\/([\w-]+)$/,
      ({ match }) => {
        const place = now.places.find((one) => one.id === match[1]);
        return place ? { data: detailOf(place) } : NOT_FOUND;
      },
    ],
    [
      'POST',
      /^\/v1\/me\/campaigns$/,
      ({ body }) => {
        const slug = String(body.slug);
        if (now.places.some((one) => one.slug === slug))
          return refuse(409, 'CAMPAIGN_SLUG_TAKEN');
        const place: Place = {
          id: `0d0e5b1f-0000-4000-8000-${String(now.places.length).padStart(12, '0')}`,
          name: String(body.name),
          slug,
          createdAt: onRecord(Date.now()),
          stoppedAt: null,
          month: { visits: 0, tips: 0, netMinor: '0' },
          visits: 0,
          weeks: [],
          page: NO_PAGE,
        };
        now.places = [place, ...now.places];
        return { status: 201, data: rowOf(place) };
      },
    ],
    [
      'PATCH',
      /^\/v1\/me\/campaigns\/([\w-]+)$/,
      ({ match, body }) => {
        const place = change(match[1], (one) => ({
          ...one,
          name: String(body.name),
        }));
        return place ? { data: rowOf(place) } : NOT_FOUND;
      },
    ],
    [
      'POST',
      /^\/v1\/me\/campaigns\/([\w-]+)\/stop$/,
      ({ match }) => {
        const place = change(match[1], (one) => ({
          ...one,
          stoppedAt: onRecord(Date.now()),
        }));
        return place ? { data: rowOf(place) } : NOT_FOUND;
      },
    ],
    [
      'PUT',
      /^\/v1\/me\/campaigns\/([\w-]+)\/page$/,
      ({ match, body }) => {
        const place = change(match[1], (one) => ({
          ...one,
          page: body as unknown as CampaignPageSettings,
        }));
        return place ? { data: place.page } : NOT_FOUND;
      },
    ],
    ['GET', /^\/v1\/me\/pro$/, () => ({ data: now.pro ? PRO : ON_FREE })],
    // As they are while pro_suggestions is off.
    [
      'GET',
      /^\/v1\/me\/suggestions$/,
      () => ({ data: { home: null, priceMinor: null, team: false } }),
    ],
    ['POST', /^\/v1\/me\/suggestions\/[\w-]+$/, () => ({ data: {} })],
    // They aren't one of the people in the trial.
    [
      'GET',
      /^\/v1\/me\/dashboard-trial\/app$/,
      () => ({ data: { ask: false } }),
    ],
    [
      'POST',
      /^\/v1\/me\/dashboard-trial\/[\w-]+$/,
      () => ({ data: { saved: true } }),
    ],
    [
      'POST',
      /^\/v1\/me\/pro\/store-purchases$/,
      () => {
        proIs(true);
        return { data: { plan: 'pro' } };
      },
    ],
    [
      'GET',
      /^\/v1\/me\/support$/,
      () => ({
        data: {
          ...recorded['/v1/me/support'].data,
          requests: now.requests,
        },
      }),
    ],
    [
      'POST',
      /^\/v1\/me\/support$/,
      ({ body }) => {
        const waiting = now.requests.filter((one) => one.status === 'waiting');
        if (waiting.length >= SUPPORT_OPEN_LIMIT)
          return refuse(409, 'SUPPORT_TOO_MANY_OPEN');
        const request: MySupportRequest = {
          id: `demo-request-${now.requests.length + 1}`,
          topic: body.topic as SupportTopic,
          createdAt: onRecord(Date.now()),
          status: 'waiting',
          priority: true,
        };
        now.requests = [request, ...now.requests];
        return { status: 201, data: request };
      },
    ],
  ],
  reset: () => {
    now = fresh();
  },
};
