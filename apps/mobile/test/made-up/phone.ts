import type { May, Phone } from '~/alerts/phone';

let may: May = 'ask';

/** The phone in a test: nobody is asked for anything real, and nothing is ever sent to it. */
export const madeUpPhone: Phone = {
  may: async () => may,
  ask: async () => (may = 'yes'),
  address: async () => 'a-made-up-address',
  moved: () => () => undefined,
};
