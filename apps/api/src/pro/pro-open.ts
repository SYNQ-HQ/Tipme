import { featureOn, type Database } from '@tipme/database';
import { liveCheckoutOpenFor, type StoreReaders } from '@tipme/payments';
import type { ApiConfig } from '../config.js';

/** Whether Pro can be bought, and where: asked by its own pages and by what suggests it. */
interface Billing {
  db: Database;
  config: ApiConfig;
  /** The checkout takes real money. */
  live: boolean;
}

export async function proBillingOpen(
  billing: Billing,
  handle: string | null,
): Promise<boolean> {
  return (
    (await featureOn(billing.db, 'live_payments')) &&
    (await proBillingOpenBesidesHold(billing, handle))
  );
}

export async function proBillingOpenBesidesHold(
  { db, config, live }: Billing,
  handle: string | null,
): Promise<boolean> {
  if (!(await featureOn(db, 'pro_billing'))) return false;
  if (!live) return true;
  return handle !== null && liveCheckoutOpenFor(config, handle);
}

/** The phone app may sell Pro: its switch, money not held, and at least one store to ask. */
export async function proStoreSalesOpen(
  db: Database,
  stores: StoreReaders,
): Promise<boolean> {
  if (!stores.apple && !stores.google) return false;
  const [on, live] = await Promise.all([
    featureOn(db, 'pro_store_sales'),
    featureOn(db, 'live_payments'),
  ]);
  return on && live;
}
