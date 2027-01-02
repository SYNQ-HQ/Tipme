import type { OpsTransactionRow } from '@tipme/contracts';
import { failedWords } from '@/lib/ops-transaction-sheet';
import { rowWords } from '@/lib/ops-transactions-view';
import { LookTag } from './ops-look';

/** A row's state, and for a withdrawal that failed, why, in words. */
export function TransactionStatus({ row }: { row: OpsTransactionRow }) {
  const why = failedWords(row);
  return (
    <>
      <LookTag word={rowWords(row).status} />
      {why && <small className="ops-tx-why">{why}</small>}
    </>
  );
}
