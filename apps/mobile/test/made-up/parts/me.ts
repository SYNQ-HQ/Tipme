import type { MadeUpPart } from '../answer';
import recorded from '../data/me.json';

let changed: Record<string, unknown> = {};
let read = new Set<string>();
/** The page's plan, when the made-up store starts or ends Pro (growth.ts). */
export const setMadeUpPlan = (plan: 'free' | 'pro') => {
  changed = { ...changed, plan };
};
const notices = () =>
  recorded['/v1/me/notifications'].data.map((one) =>
    read.has(one.id) ? { ...one, read: true } : one,
  );
const profile = () => ({ ...recorded['/v1/me/profile'].data, ...changed });

/** Adaeze Okon: Home, Earnings, reports, codes, Settings and the rest that only reads. */
export const me: MadeUpPart = {
  reads: recorded,
  routes: [
    ['GET', /^\/v1\/me\/profile$/, () => ({ data: profile() })],
    [
      'PATCH',
      /^\/v1\/me\/profile$/,
      ({ body }) => {
        changed = { ...changed, ...body };
        return { data: profile() };
      },
    ],
    ['POST', /^\/v1\/auth\/sign-out/, () => ({ data: null })],
    [
      'GET',
      /^\/v1\/me\/notifications$/,
      ({ query }) => ({
        data: query.get('unreadOnly')
          ? notices().filter((one) => !one.read)
          : notices(),
      }),
    ],
    [
      'POST',
      /^\/v1\/me\/notifications\/read$/,
      ({ body }) => {
        for (const id of body.ids as string[]) read.add(id);
        return { data: null };
      },
    ],
  ],
  reset: () => {
    changed = {};
    read = new Set();
  },
};
