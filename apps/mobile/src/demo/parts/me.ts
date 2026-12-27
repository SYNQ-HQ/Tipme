import type { DemoPart } from '../answer';
import recorded from '../data/me.json';

let changed: Record<string, unknown> = {};
const profile = () => ({ ...recorded['/v1/me/profile'].data, ...changed });

/** Adaeze Okon: Home, Earnings, reports, codes, Settings and the rest that only reads. */
export const me: DemoPart = {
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
  ],
  reset: () => {
    changed = {};
  },
};
