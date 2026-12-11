import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  UseGuards,
} from '@nestjs/common';
import {
  recordedProviderName,
  type ApiDataResponse,
  type OpsOrganisationMoney,
} from '@tipme/contracts';
import {
  giftWaitHours,
  givingFeeRatesInForce,
  givingLimitsInForce,
  organisationBankNow,
  organisationFeeFacts,
  organisationHeld,
  organisationOwed,
  organisationPaymentAccounts,
  type OrganisationAccountRow,
  type PayoutProviderSet,
} from '@tipme/database';
import { PAYOUT_PROVIDERS_TOKEN } from '../checkout/payment-provider.provider.js';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { GivingEnabledGuard } from '../giving/giving-enabled.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { DatabaseProvider } from '../infra/database.js';
import { OpsPermission } from './permission.decorator.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One organisation's money for staff (Giving slice 3a, Task 4): the fee in force, each partner
 * account apart with its balance read live, the bank, what TipMe holds and owes it, and the
 * release wait now. Reading is `giving.manage`, no fresh code. 404 unless the `giving` switch is on.
 * `heldMinor` is the organisation's `held_for_recipients` and `owedMinor` its `organisation_payable`.
 */
@Controller('v1/ops/giving')
@UseGuards(GivingEnabledGuard)
export class OpsGivingSettlementOpsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
    @Inject(PAYOUT_PROVIDERS_TOKEN)
    private readonly providers: PayoutProviderSet,
  ) {}

  @Get('organisations/:organisationId/money')
  @RateLimit('ops_read')
  @OpsPermission('giving.manage')
  @Header('Cache-Control', 'private, no-store')
  async money(
    @Param('organisationId') organisationId: string,
  ): Promise<ApiDataResponse<OpsOrganisationMoney>> {
    if (!UUID.test(organisationId))
      throw new CodedHttpException(404, 'GIVING_ORGANISATION_NOT_FOUND');
    const { db } = this.database;
    const facts = await organisationFeeFacts(db, organisationId);
    if (!facts)
      throw new CodedHttpException(404, 'GIVING_ORGANISATION_NOT_FOUND');
    const now = new Date();
    const [rates, limits, held, owed, bank, accounts] = await Promise.all([
      givingFeeRatesInForce(db, now),
      givingLimitsInForce(db, now),
      organisationHeld(db, organisationId),
      organisationOwed(db, organisationId),
      organisationBankNow(db, organisationId),
      this.accounts(organisationId),
    ]);
    const planBps = facts.plan === 'pro' ? rates.proBps : rates.freeBps;
    return {
      data: {
        fee: {
          inForceBps: Number(facts.customFeeBps ?? planBps),
          customBps:
            facts.customFeeBps === null ? null : String(facts.customFeeBps),
          freeBps: Number(rates.freeBps),
          proBps: Number(rates.proBps),
        },
        accounts,
        bank,
        heldMinor: String(held),
        owedMinor: String(owed),
        waitHoursNow: await giftWaitHours(db, organisationId, now, limits),
      },
    };
  }

  /** Each account on each configured provider (a provider is read once), receive-only first. */
  private async accounts(
    organisationId: string,
  ): Promise<OpsOrganisationMoney['accounts']> {
    const seen = new Set<string>();
    const rows: OpsOrganisationMoney['accounts'] = [];
    for (const provider of [
      this.providers.active,
      ...this.providers.withdrawOnly,
    ]) {
      const recorded = recordedProviderName(provider.name);
      if (seen.has(recorded)) continue;
      seen.add(recorded);
      const found = await organisationPaymentAccounts(this.database.db, {
        organisationId,
        provider: recorded,
      });
      const one = async (
        kind: 'receive_only' | 'merchant',
        row: OrganisationAccountRow | null,
      ) => {
        if (!row) return;
        const reference = row.providerAccountReference;
        rows.push({
          kind,
          status: row.status,
          referenceEnd: reference ? reference.slice(-6) : null,
          balanceMinor: await this.balance(provider, reference),
        });
      };
      await one('receive_only', found.receiveOnly);
      await one('merchant', found.merchant);
    }
    return rows;
  }

  /** The partner's balance for one account; null when there is no reference or the read fails. */
  private async balance(
    provider: PayoutProviderSet['active'],
    reference: string | null,
  ): Promise<string | null> {
    if (!reference) return null;
    try {
      const { availableMinor } = await provider.payoutBalance(reference, 'NGN');
      return String(availableMinor);
    } catch {
      return null;
    }
  }
}
