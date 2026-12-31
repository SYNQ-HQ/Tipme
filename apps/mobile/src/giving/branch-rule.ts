import type { GivingOrganisationDetail } from '@tipme/contracts';
import { branchesInForce } from '@tipme/domain';

/** Whether this person sees more than one branch's gifts. */
export const seesBranches = (organisation: GivingOrganisationDetail) =>
  branchesInForce(organisation) && organisation.role !== 'branch_admin';
