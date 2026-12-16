import { readFileSync } from 'node:fs';
import { MAIL_TYPES } from '../../dist/index.js';
import { PREVIOUS_SAMPLES } from './previous-samples.mjs';

const BEFORE_M2 = JSON.parse(
  readFileSync(new URL('./text-before-m2.json', import.meta.url), 'utf8'),
);

/** Variants the samples don't reach: each branch a template has for its slab, tone or blocks. */
const EXTRA = [
  [
    'tip_received',
    {
      firstName: 'Ada',
      netMinor: '405050',
      supporterLabel: null,
      pretendPayment: true,
    },
  ],
  [
    'tip_received',
    {
      firstName: 'Ada',
      netMinor: '200000',
      supporterLabel: 'Tobi',
      pretendPayment: false,
      hasNote: false,
      minWithdrawalMinor: '200000',
    },
  ],
  [
    'weekly_report',
    { isoWeek: '2026-W50', totalNetMinor: '200000', tipCount: 1 },
  ],
  [
    'business_invitation',
    {
      code: 'SAMPLEC2DEFGHJKM',
      businessName: 'The Yellow Chilli',
      kind: 'manager',
      role: 'owner',
    },
  ],
  [
    'business_invitation',
    {
      code: 'SAMPLEC2DEFGHJKM',
      businessName: 'The Yellow Chilli',
      locationName: 'Lekki',
      kind: 'manager',
      role: 'location_manager',
    },
  ],
  [
    'payout_destination_changed',
    {
      bankName: 'Example Bank',
      last4: '1234',
      previousBankName: 'Other Bank',
      previousLast4: '6789',
      businessName: 'The Yellow Chilli',
    },
  ],
  [
    'payout_destination_changed',
    {
      bankName: 'Example Bank',
      last4: '1234',
      previousBankName: 'Other Bank',
      previousLast4: '6789',
      organisationName: 'Hope Trust',
    },
  ],
];

/**
 * Every email the tests render to prove a layout change: each type's sample, last release's
 * sample, the text-before-M2 data and the extra variants above. Keys are stable.
 */
export function mailCases() {
  const cases = [];
  for (const id of Object.keys(MAIL_TYPES).sort())
    cases.push({ key: `${id}#sample`, id, data: MAIL_TYPES[id].sample });
  for (const [id, data] of Object.entries(PREVIOUS_SAMPLES).sort(([a], [b]) =>
    a.localeCompare(b),
  ))
    cases.push({ key: `${id}#previous`, id, data });
  BEFORE_M2.forEach(({ id, data }, i) =>
    cases.push({ key: `${id}#before-m2-${i}`, id, data }),
  );
  EXTRA.forEach(([id, data], i) =>
    cases.push({ key: `${id}#extra-${i}`, id, data }),
  );
  return cases;
}

/** The two footers: with an Email settings link and without. */
export const CASE_CONTEXTS = {
  settings: {
    webOrigin: 'https://usetipme.xyz',
    unsubscribeUrl: 'https://usetipme.xyz/email-settings?u=abc&s=def',
  },
  plain: { webOrigin: 'https://usetipme.xyz', unsubscribeUrl: null },
};
