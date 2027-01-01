import type { BusinessDetail } from '@tipme/contracts';
import {
  businessFreeLimits,
  businessFreeLimitsOn,
  featureOn,
  withBusinessPlan,
  type Database,
} from '@tipme/database';

/**
 * Business Pro: the plan, usage and lapse join a business's detail only with the business_pro switch
 * on, Business Free's limits (`freeLimits`) only with business_free_limits on too, and `extras` only
 * with business_pro_extras.
 */
export async function detailWithPlan(
  db: Database,
  detail: BusinessDetail,
): Promise<BusinessDetail> {
  if (!(await featureOn(db, 'business_pro'))) return detail;
  const planned = {
    ...(await withBusinessPlan(db, detail)),
    ...((await featureOn(db, 'business_pro_extras')) && {
      extras: true as const,
    }),
  };
  if (!(await businessFreeLimitsOn(db))) return planned;
  const freeLimits = await businessFreeLimits(db, detail.id, detail.you);
  return freeLimits ? { ...planned, freeLimits } : planned;
}
