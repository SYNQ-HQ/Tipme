import type { Bought, Shop } from '~/pro/shop';
import { say } from '~/ui/toast';
import { endDemoPro } from './parts/growth';

const month: Bought = { id: 'demo', waiting: false, purchase: null };
const aMoment = () => new Promise((resolve) => setTimeout(resolve, 600));

/** The demo's store: no store is asked and nobody pays, but the app's own steps are the real ones. */
export const demoShop: Shop = {
  listen: () => () => undefined,
  price: async () => ({ shown: '₦5,000.00', nairaMinor: '500000' }),
  buy: async () => {
    await aMoment();
    return [month];
  },
  held: async () => [],
  finish: async () => undefined,
  manage: async () => {
    endDemoPro();
    say('In the demo this ends Pro at once, so you can try getting it.');
  },
};
