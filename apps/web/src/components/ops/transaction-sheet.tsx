'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type {
  OpsProDetail,
  OpsTransactionDetail,
  OpsTransactionKind,
  OpsTransactionParty,
} from '@tipme/contracts';
import { Money } from '@/components/money';
import { nairaCode as naira } from '@/lib/money';
import { refusalWords } from '@/lib/ops-answers';
import { can, useOpsAccess } from '@/lib/ops-client';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';
import { sheetRows, type SheetRow } from '@/lib/ops-transaction-sheet';
import { stepWords, timeWords } from '@/lib/ops-transactions-view';
import {
  ActionOutcome,
  outcomeOf,
  type ActionOutcomeState,
} from './action-outcome';
import {
  LookBanner,
  LookRow,
  LookSheet,
  LookTag,
  useLookPill,
} from './ops-look';
import { ReasonAction } from './reason-action';
import { TipRefund } from './tip-refund';

export interface OpenTransaction {
  kind: OpsTransactionKind;
  id: string;
}

const TITLES: Record<OpsTransactionKind, string> = {
  tips: 'Tip',
  withdrawals: 'Withdrawal',
  refunds: 'Refund',
  pro: 'Pro payment',
};

/** The page of someone's money; null where there is none to open (a person with no account, an app). */
export const moneyHref = (party: OpsTransactionParty): string | null =>
  !party.money
    ? null
    : 'userId' in party.money
      ? `/ops/users/${party.money.userId}/money`
      : `/ops/businesses/${party.money.businessId}/money`;

/**
 * One tip, withdrawal, refund or Pro payment (board batch 54), over the list or the person's money
 * page. Reading it is audited by the server. What a supporter wrote is never read here.
 */
export function TransactionSheet({
  open,
  onClose,
  onOpen,
  here,
}: {
  open: OpenTransaction | null;
  onClose: () => void;
  onOpen: (next: OpenTransaction) => void;
  /** The money page it is opened over, so it isn't offered again. */
  here?: string;
}) {
  return (
    <LookSheet
      open={open !== null}
      onClose={onClose}
      title={open ? TITLES[open.kind] : 'Transaction'}
      testId="transaction-sheet"
    >
      {open && (
        <Body
          key={`${open.kind}/${open.id}`}
          open={open}
          onOpen={onOpen}
          here={here}
        />
      )}
    </LookSheet>
  );
}

function Body({
  open,
  onOpen,
  here,
}: {
  open: OpenTransaction;
  onOpen: (next: OpenTransaction) => void;
  here?: string;
}) {
  const access = useOpsAccess();
  const pill = useLookPill();
  const [read, setRead] = useState<
    { detail: OpsTransactionDetail; at: number } | 'failed' | null
  >(null);
  const load = useCallback(
    () =>
      opsFetch<OpsTransactionDetail>(
        `/v1/ops/transactions/${open.kind}/${open.id}`,
      ).then((answer) =>
        // Read again after asking for something: a dropped connection keeps what is on screen.
        setRead((was) =>
          answer.ok
            ? { detail: answer.data, at: Date.now() }
            : was && was !== 'failed'
              ? was
              : 'failed',
        ),
      ),
    [open.kind, open.id],
  );
  useEffect(() => {
    void load();
  }, [load]);

  if (read === 'failed')
    return (
      <LookBanner
        icon="info"
        title="We couldn’t load it"
        action={{
          label: 'Try again',
          onClick: () => {
            setRead(null);
            void load();
          },
        }}
      >
        The connection may have dropped. Nothing was changed.
      </LookBanner>
    );
  if (!read)
    return (
      <p className="ops-mute" role="status">
        Loading it
      </p>
    );
  const { detail, at } = read;
  const money = can(access, 'private.view') ? moneyHref(detail.party) : null;
  const repair = can(access, 'payments.repair');
  return (
    <>
      {sheetRows(detail, at).map((row) => (
        <Row key={row.label} row={row} />
      ))}
      {detail.steps.length > 0 && (
        <>
          <h3 className="ops-tx-h3">What happened</h3>
          <ol className="ops-tx-steps">
            {detail.steps.map((step) => (
              <li key={`${step.what}${step.at}`}>
                <span>{stepWords(detail, step.what)}</span>
                <small>{timeWords(step.at, at)}</small>
              </li>
            ))}
          </ol>
        </>
      )}
      <div className="ops-tx-acts">
        {detail.kind === 'refunds' && detail.what === 'tip' && (
          <button
            type="button"
            className={pill('main')}
            onClick={() => onOpen({ kind: 'tips', id: detail.ofId })}
          >
            Open the tip
          </button>
        )}
        {money && money !== here && (
          <Link
            className={pill(
              detail.kind === 'refunds' && detail.what === 'tip'
                ? 'quiet'
                : 'main',
            )}
            href={money}
          >
            Open their money
          </Link>
        )}
      </div>
      {repair && detail.kind === 'tips' && detail.state === 'paid' && (
        <TipRefund tipId={detail.id} />
      )}
      {repair && detail.kind === 'pro' && (
        <ProRefund payment={detail} onAsked={() => void load()} />
      )}
    </>
  );
}

function Row({ row }: { row: SheetRow }) {
  let right: ReactNode = null;
  if (row.minor !== undefined)
    right = (
      <b className="dp-num">
        <Money minor={row.minor} />
      </b>
    );
  else if (row.tag) right = <LookTag word={row.tag} />;
  return (
    <LookRow label={row.label} right={right}>
      {row.code ? <code>{row.code}</code> : row.says}
    </LookRow>
  );
}

/** "Refund…" on a Pro month the member asked to have back: the page card's own words and rules. */
function ProRefund({
  payment,
  onAsked,
}: {
  payment: OpsProDetail;
  onAsked: () => void;
}) {
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  if (outcome) return <ActionOutcome outcome={outcome} />;
  if (!payment.refundable) return null;
  const ask = async (reason: string) => {
    const answer = await opsAct<{ refundId: string }>(
      `/v1/ops/pro/purchases/${payment.id}/refund`,
      { method: 'POST', body: { reason } },
    );
    if (answer.kind === 'refused')
      return answer.code === 'PRO_REFUNDS_OFF'
        ? 'Pro refunds were switched off. Nothing was asked.'
        : answer.code === 'PRO_REFUND_REFUSED'
          ? 'This payment can’t be refunded now. Nothing was asked.'
          : refusalWords(answer);
    setOutcome(
      outcomeOf(
        answer,
        `Refund of ${naira(payment.amountMinor)} asked. It goes to our payment partner next; the month ends when they confirm it.`,
        'Nothing is refunded until a second person approves.',
      ),
    );
    onAsked();
    return null;
  };
  return (
    <ReasonAction
      open="Refund…"
      field="What did the member ask, and how?"
      submit="Ask for the refund"
      hint="They get the full amount back on the card they paid with. Recorded in the audit log with your name and the time. A second person approves before anything is refunded."
      onSubmit={ask}
    />
  );
}
