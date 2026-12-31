import type { Bought, Shop } from '~/pro/shop';
import { endMadeUpPro } from './parts/growth';

const month: Bought = { id: 'made-up', waiting: false, purchase: null };
const aMoment = () => new Promise((resolve) => setTimeout(resolve, 600));

/** The store in a test: nobody pays, but the app's own steps are the real ones. */
export const madeUpShop: Shop = {
  listen: () => () => undefined,
  price: async () => ({ shown: '₦5,000.00', nairaMinor: '500000' }),
  buy: async () => {
    await aMoment();
    return [month];
  },
  held: async () => [],
  finish: async () => undefined,
  manage: async () => {
    endMadeUpPro();
  },
};
