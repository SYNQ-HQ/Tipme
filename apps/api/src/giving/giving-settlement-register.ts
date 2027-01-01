import { randomUUID } from 'node:crypto';
import { recordedProviderName } from '@tipme/contracts';
import {
  safeError,
  type Database,
  type PayoutDestinationStatus,
} from '@tipme/database';
import {
  addInNaira,
  type AddedDestination,
  type BankToRegister,
  type DestinationProvider,
} from '../profiles/register-bank-everywhere.js';

/**
 * One partner account an organisation's bank is registered on. `paymentAccountId` is TipMe's row
 * for it, null at an accountless (pretend) provider where the organisation's own id stands in as
 * `accountReference`.
 */
export interface OrganisationAccountTarget {
  paymentAccountId: string | null;
  accountReference: string;
}

/**
 * Spec §8 (slice 3a): an organisation's bank is registered on EVERY account it has at the active
 * provider, so each account's part can be paid to the one bank the screen shows. This is
 * `registerBankEverywhere`'s sibling: that helper is keyed by provider and takes one account per
 * provider, and an organisation holds two at one (a receive-only account that withdrawals are paid
 * from, and the merchant account its gifts land on). The person's helper is not changed.
 *
 * - The first account's add and save are the request's: their failure is the request's failure
 *   (the caller wraps the add in `callActive`, so it answers as the route always has).
 * - Each later account follows. A refusal or error there is logged for staff
 *   (`giving_settlement.bank_register_failed`, the error's type only) and leaves only that
 *   account needing action, as the person's helper does for another provider.
 * - Every save of the change shares one `changeId`, so the owner gets one email and one audit row.
 *
 * The caller spends the email code and checks the name once, before this. Only the first save
 * (`first`) carries a review's details; the rest join it.
 */
export async function registerOrganisationBank<
  P extends DestinationProvider,
>(input: {
  db: Database;
  organisationId: string;
  provider: P;
  /** Its accounts at that provider, the one withdrawals are paid from first. */
  accounts: readonly OrganisationAccountTarget[];
  bank: BankToRegister;
  save(
    added: AddedDestination,
    status: PayoutDestinationStatus,
    changeId: string,
    account: OrganisationAccountTarget,
    first: boolean,
  ): Promise<void>;
  /** Staff log lines for the accounts after the first. */
  log(entry: Record<string, unknown>): void;
  /** Wraps the first account's add, so its failure answers as the route always has. */
  callActive<T>(step: 'add', call: () => Promise<T>): Promise<T>;
  /** The first account's status read failed: logged as the route always has. */
  onFirstUnread(error: unknown): void;
}): Promise<{ registered: number; needsAction: number }> {
  const [firstAccount, ...rest] = input.accounts;
  if (!firstAccount)
    throw new Error('registerOrganisationBank needs an account');
  const changeId = randomUUID();
  const providerName = recordedProviderName(input.provider.name);
  const { bank } = input;

  const register = async (
    account: OrganisationAccountTarget,
    first: boolean,
    step: { now: string },
  ): Promise<void> => {
    step.now = 'add';
    const add = () =>
      addInNaira(
        input.db,
        { organisationId: input.organisationId },
        input.log,
        () =>
          input.provider.addPayoutDestination(account.accountReference, {
            accountNumber: bank.accountNumber,
            accountName: bank.accountName,
            bankCode: bank.bankCode,
          }),
      );
    const added = first ? await input.callActive('add', add) : await add();
    // The add's key is fixed per account number, so its answer can be an old one replayed: the
    // read decides. Unread is under review, and the next visit or sweep reads it again.
    step.now = 'read';
    let status: PayoutDestinationStatus;
    try {
      status = await input.provider.payoutDestinationStatus(
        account.accountReference,
        added.destinationRef,
      );
    } catch (error) {
      if (first) input.onFirstUnread(error);
      else
        input.log({
          event: 'giving_settlement.bank_status_unread',
          provider: providerName,
          ...safeError(error),
        });
      status = 'pending_review';
    }
    step.now = 'save';
    await input.save(added, status, changeId, account, first);
  };

  await register(firstAccount, true, { now: 'add' });
  let registered = 1;
  let needsAction = 0;
  for (const account of rest) {
    const step = { now: 'add' };
    try {
      await register(account, false, step);
      registered += 1;
    } catch (error) {
      // The error's type only: a partner message could repeat what it was sent.
      input.log({
        event: 'giving_settlement.bank_register_failed',
        provider: providerName,
        step: step.now,
        ...safeError(error),
      });
      needsAction += 1;
    }
  }
  return { registered, needsAction };
}
