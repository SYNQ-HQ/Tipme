'use client';
import { Fragment } from 'react';
import type { ReactNode } from 'react';
import type { CollectStatusView, DashboardSummary } from '@tipme/contracts';
import { COLLECT_COPY, COLLECT_HELD_WORDS } from '@tipme/contracts/copy';
import { usePanel } from '@/components/dashboard/use-panel';
import { Money } from '@/components/money';

/**
 * You collect (plan Task 14, spec §2.1): the signed-in recipient's collect state, from
 * `GET /v1/me/collect`. Only a 404 means "not on You collect" (`direct`): a page then shows exactly
 * what it showed before. Any other failure before a first answer (a 429, 5xx, time limit or no
 * connection) is `failed`, never read as direct, so a collect recipient is never shown today's
 * screens by mistake. After a first answer, a failed re-read keeps it.
 */
export function useCollectStatus(): {
  collect: CollectStatusView | null;
  /** The read answered: the status arrived, or a 404 said they are not on You collect. */
  known: boolean;
  /** No answer yet, and the last read failed with anything but a 404. */
  failed: boolean;
  reload: () => Promise<void>;
} {
  // A tip changes what is kept, a check that ends writes a notification, and a withdrawal ends
  // the first-withdrawal cap.
  const panel = usePanel<CollectStatusView>('/v1/me/collect', {
    live: [
      'tips.changed',
      'payments.changed',
      'notifications.changed',
      'withdrawals.changed',
    ],
  });
  const collect = panel.data?.mode === 'collect' ? panel.data : null;
  const direct = panel.data === null && panel.failedStatus === 404;
  return {
    collect,
    known: panel.data !== null || direct,
    failed:
      panel.data === null &&
      panel.failedStatus !== null &&
      panel.failedStatus !== 404,
    reload: panel.reload,
  };
}

/**
 * A §10 sentence that takes an amount, with the amount in the money face: the words stay
 * COLLECT_COPY's own, and only the amount is a Money.
 */
export function withAmount(
  sentence: (amount: string) => string,
  minor: string,
): ReactNode {
  const mark = '\u0000';
  const [before = '', after = ''] = sentence(mark).split(mark);
  return (
    <Fragment>
      {before}
      <Money minor={minor} />
      {after}
    </Fragment>
  );
}

/**
 * Older notes beside a balance: kept until they add a bank account, or arriving once verified,
 * and, on its own line, what is on hold while a refund of one of their tips is settled (RM7). Home
 * and Withdraw now say these as the one total's parts (MoneyTotal, flow fixes #9), with dispute
 * holds under On hold too. All are "0" for everyone else, so nothing shows for them.
 */
export function CollectHeldNotes({
  summary,
  className,
  refundHeld = true,
  amount = (minor) => <Money minor={minor} />,
}: {
  summary: Pick<
    DashboardSummary,
    'keptMinor' | 'onItsWayMinor' | 'refundHeldMinor'
  >;
  className: string;
  /** False where the refund-held part is said on its own (Home, under the balance: R5-M2). */
  refundHeld?: boolean;
  /** How an amount is drawn: the poster passes its hideable Amount (Hide balance). */
  amount?: (minor: string) => ReactNode;
}) {
  return (
    <>
      {summary.keptMinor !== '0' && (
        <span className={className} data-testid="kept">
          {amount(summary.keptMinor)} {COLLECT_COPY.balanceNote}
        </span>
      )}
      {summary.onItsWayMinor !== '0' && (
        <span className={className} data-testid="on-its-way">
          {COLLECT_COPY.onItsWay} {amount(summary.onItsWayMinor)}
        </span>
      )}
      {refundHeld && summary.refundHeldMinor !== '0' && (
        <span className={className} data-testid="refund-held">
          {COLLECT_HELD_WORDS.refundHeld} {amount(summary.refundHeldMinor)}
        </span>
      )}
    </>
  );
}
