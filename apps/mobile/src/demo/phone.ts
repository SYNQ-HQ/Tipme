import type { May, Phone } from '~/alerts/phone';

let may: May = 'ask';

/** The demo's phone: nobody is asked for anything real, and nothing is ever sent to it. */
export const demoPhone: Phone = {
  may: async () => may,
  ask: async () => (may = 'yes'),
  address: async () => 'the-demo-has-no-address',
  moved: () => () => undefined,
};
