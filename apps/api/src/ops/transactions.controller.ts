import { Controller, Get, Header, Inject, Param, Query } from '@nestjs/common';
import {
  OPS_TRANSACTION_KINDS,
  opsTransactionsQuerySchema,
  type ApiDataResponse,
  type OpsTransactionDetail,
  type OpsTransactionKind,
  type OpsTransactionsPage,
  type OpsTransactionsQuery,
} from '@tipme/contracts';
import {
  listOpsTransactions,
  readOpsTransaction,
  recordAudit,
} from '@tipme/database';
import { RateLimit } from '../checkout/rate-limit.guard.js';
import { CodedHttpException } from '../http/coded.exception.js';
import { ZodValidationPipe } from '../http/zod-validation.pipe.js';
import { DatabaseProvider } from '../infra/database.js';
import { CurrentOps, type OpsContext } from './ops.guard.js';
import { OpsPermission } from './permission.decorator.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ONE: Record<OpsTransactionKind, string> = {
  tips: 'tip',
  withdrawals: 'payout',
  refunds: 'refund',
  pro: 'pro_purchase',
};

/** What a list asked for, for the audit row: the filters, and only the length of any search. */
function describe(query: OpsTransactionsQuery): string {
  const { kind, page, perPage, q = '', ...filters } = query;
  return [
    kind,
    `page ${page} of ${perPage}`,
    ...Object.entries(filters)
      .filter(([, value]) => value)
      .map(([name, value]) => `${name} ${String(value)}`),
    ...(q ? [`search of ${q.length} characters`] : []),
  ].join(', ');
}

/**
 * Transactions (board batch 54, approved 2 Jan 2027): every tip, withdrawal, refund and Pro payment, a
 * page at a time, for `search.view`. Reading only. Each look is audited, without what was typed. No
 * supporter's name or note is ever in an answer, and a bank is its last four digits.
 */
@Controller('v1/ops/transactions')
export class OpsTransactionsController {
  constructor(
    @Inject(DatabaseProvider) private readonly database: DatabaseProvider,
  ) {}

  @Get()
  @RateLimit('ops_read')
  @OpsPermission('search.view')
  @Header('Cache-Control', 'private, no-store')
  async list(
    @CurrentOps() ops: OpsContext,
    @Query(new ZodValidationPipe(opsTransactionsQuerySchema))
    query: OpsTransactionsQuery,
  ): Promise<ApiDataResponse<OpsTransactionsPage>> {
    await recordAudit(this.database.db, {
      staffUserId: ops.userId,
      action: 'transactions.listed',
      permission: 'search.view',
      subjectType: 'transactions',
      subjectId: describe(query),
    });
    return {
      data: await listOpsTransactions(this.database.db, query, {
        now: new Date(),
      }),
    };
  }

  @Get(':kind/:id')
  @RateLimit('ops_read')
  @OpsPermission('search.view')
  @Header('Cache-Control', 'private, no-store')
  async read(
    @CurrentOps() ops: OpsContext,
    @Param('kind') name: string,
    @Param('id') id: string,
  ): Promise<ApiDataResponse<OpsTransactionDetail>> {
    const kind = OPS_TRANSACTION_KINDS.find((known) => known === name);
    const found =
      kind && UUID.test(id)
        ? await readOpsTransaction(this.database.db, {
            kind,
            id,
            now: new Date(),
          })
        : null;
    if (!kind || !found) throw new CodedHttpException(404, 'NOT_FOUND');
    await recordAudit(this.database.db, {
      staffUserId: ops.userId,
      action: 'transaction.viewed',
      permission: 'search.view',
      subjectType: ONE[kind],
      subjectId: id,
    });
    return { data: found };
  }
}
