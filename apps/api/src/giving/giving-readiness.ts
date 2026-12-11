import {
  featureOn,
  providersOf,
  wiredRoutes,
  type Database,
  type GiftCollections,
} from '@tipme/database';
import type { GivingReadiness } from '@tipme/domain';

/** What this copy can take gifts on right now: its wired routes and the `giving_collect` switch. */
export async function givingReadinessNow(
  db: Database,
  collections: GiftCollections,
): Promise<GivingReadiness> {
  return {
    wired: wiredRoutes(collections),
    providers: providersOf(collections),
    collectOn: await featureOn(db, 'giving_collect'),
  };
}
