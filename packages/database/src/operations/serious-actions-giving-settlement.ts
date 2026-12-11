/*
 * Slice 3's serious actions register here (Giving phase 2 foundation). Build each with `acting`
 * from serious-actions-acting.ts and call `registerSeriousAction` for it. Task 2 registers the two
 * fee actions; Tasks 3 and 5 add the limits and bank name ones.
 */
import { eq } from 'drizzle-orm';
import { givingOrganisations } from '../schema.js';
import { OperationError } from './errors.js';
import {
  checkedGivingFeeBps,
  GIVING_FEE_SET_ACTION,
  GIVING_FEES_CHANGE_ACTION,
  givingFeeRatesInForce,
  givingRatesWords,
  organisationCustomFee,
  setGivingFeeRates,
  setOrganisationFee,
} from './giving-fee-settings.js';
import { givingOrganisationPeople } from './giving-ops.js';
import { percentOf } from './plan-fee-rates.js';
import { acting } from './serious-actions-acting.js';
import { registerSeriousAction } from './serious-actions.js';

/*
 * The gift fee per plan: for new gifts only. Pinned on the row in force and both rates, so a change
 * made while this waited makes it stale. Nobody is its subject: it applies to every organisation.
 */
const givingFeesChange = acting<{ freeBps: string; proBps: string }>({
  name: GIVING_FEES_CHANGE_ACTION,
  permission: 'giving.fees',
  target: () => 'giving_fees',
  current: async (tx) => {
    const rates = await givingFeeRatesInForce(tx);
    return {
      id: rates.rowId,
      freeBps: String(rates.freeBps),
      proBps: String(rates.proBps),
    };
  },
  describe: async (tx, payload) => {
    const to = {
      freeBps: checkedGivingFeeBps(payload.freeBps),
      proBps: checkedGivingFeeBps(payload.proBps),
    };
    const from = await givingFeeRatesInForce(tx);
    return `Change TipMe’s Giving fee from ${givingRatesWords(from)} to ${givingRatesWords(to)}, for new gifts only`;
  },
  act: (tx, payload, context) =>
    setGivingFeeRates(tx, {
      freeBps: checkedGivingFeeBps(payload.freeBps),
      proBps: checkedGivingFeeBps(payload.proBps),
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
    }),
});

const organisationNameOf = async (
  tx: Parameters<typeof organisationCustomFee>[0],
  organisationId: string,
) => {
  const [row] = await tx
    .select({ name: givingOrganisations.name })
    .from(givingOrganisations)
    .where(eq(givingOrganisations.id, organisationId));
  if (!row) throw new OperationError('GIVING_ORGANISATION_NOT_FOUND');
  return row.name;
};

/** `customBps: null` clears the fee, back to the plan rate. */
const checkedCustomBps = (value: unknown): bigint | null =>
  value === null ? null : checkedGivingFeeBps(value);

/*
 * One organisation's own fee. Pinned on the fee it has now, so a change made while this waited
 * makes it stale. The organisation's own admins can't ask for or decide it, even when they are staff.
 */
const givingFeeSet = acting<{
  organisationId: string;
  customBps: string | null;
}>({
  name: GIVING_FEE_SET_ACTION,
  permission: 'giving.fees',
  subjects: ({ organisationId }, db) =>
    givingOrganisationPeople(db, organisationId),
  target: ({ organisationId }) => organisationId,
  current: async (tx, { organisationId }) => {
    const custom = await organisationCustomFee(tx, organisationId);
    return { customBps: custom === null ? null : String(custom) };
  },
  describe: async (tx, { organisationId, customBps }) => {
    const to = checkedCustomBps(customBps);
    const from = await organisationCustomFee(tx, organisationId);
    const name = await organisationNameOf(tx, organisationId);
    if (to === null)
      return `Clear ${name}’s own Giving fee${from === null ? '' : ` (now ${percentOf(from)})`}, so it pays the plan rate for new gifts`;
    return `${from === null ? 'Set' : 'Change'} ${name}’s own Giving fee ${from === null ? '' : `from ${percentOf(from)} `}to ${percentOf(to)} on Free and Pro, for new gifts only`;
  },
  act: (tx, { organisationId, customBps }, context) =>
    setOrganisationFee(tx, {
      organisationId,
      customBps: checkedCustomBps(customBps),
      staffUserId: context.actorId,
      approvedBy: context.approverId ?? null,
      reason: context.reason,
      now: context.now,
    }).then((set) => ({
      customBps: set.customBps === null ? null : String(set.customBps),
    })),
});

export function registerGivingSettlementActions(): void {
  registerSeriousAction(givingFeesChange);
  registerSeriousAction(givingFeeSet);
}
