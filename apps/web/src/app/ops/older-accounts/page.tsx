'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { OpsOlderAccount, OpsOlderAccounts } from '@tipme/contracts';
import { Button, Skeleton, Slip } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Banner } from '@/components/dashboard-poster';
import {
  ActionOutcome,
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import {
  GiantCount,
  OpsCard,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
import { ReasonAction } from '@/components/ops/reason-action';
import { olderAccountLine } from '@/lib/collect-move';
import { refusalWords } from '@/lib/ops-answers';
import { can, useOpsAccess } from '@/lib/ops-client';
import { listCount } from '@/lib/ops-poster';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';

const PATH = '/v1/ops/older-accounts';
const HI = 'On an older account:';
const SAY =
  'People whose tips still go to an older account. Supporters leave TipMe to pay them.';
const CLOSED = 'Nobody can be offered a move yet';
/** Quiet words: the poster's and the redesign's class, and today's. */
const MUTE = 'ops-mute tm-hint';

/**
 * Older accounts (board batch 50, approved 1 Jan 2027): everyone whose tips still go to an account of their
 * own, and the offer to move them to You collect. One person offers, a second approves, and only the
 * person themselves can take it up. Nothing here moves money: what an account holds follows its owner
 * later, by itself, and only with `collect_move_balances` on.
 */
export default function OlderAccountsPage() {
  const poster = useOpsPosterOn();
  const manage = can(useOpsAccess(), 'collect.manage');
  const [list, setList] = useState<OpsOlderAccounts | null>(null);
  const [failed, setFailed] = useState(false);
  const [offering, setOffering] = useState<OpsOlderAccount | null>(null);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  const show = useCallback(
    (answer: Awaited<ReturnType<typeof opsFetch<OpsOlderAccounts>>>) => {
      setFailed(!answer.ok);
      if (answer.ok) setList(answer.data);
    },
    [],
  );
  const load = useCallback(
    async () => show(await opsFetch<OpsOlderAccounts>(PATH)),
    [show],
  );
  useEffect(() => {
    void opsFetch<OpsOlderAccounts>(PATH).then(show);
  }, [show]);

  const act = async (path: string, reason: string, done: string) => {
    setOutcome(null);
    const answer = await opsAct<OpsOlderAccounts>(path, {
      method: 'POST',
      body: { reason },
    });
    if (answer.kind === 'refused') return refusalWords(answer);
    setOffering(null);
    setOutcome(outcomeOf(answer, done, 'They haven’t been told anything.'));
    await load();
    return null;
  };

  const body = list && (
    <>
      {offering && (
        <Offer
          key={offering.profileId}
          row={offering}
          onCancel={() => setOffering(null)}
          onSend={(reason) =>
            act(
              `${PATH}/${offering.profileId}/offer`,
              reason,
              `@${offering.handle} has been offered a move, by email and on their Home.`,
            )
          }
        />
      )}
      {list.rows.length === 0 ? (
        <p className={MUTE}>Nobody is on an older account.</p>
      ) : (
        <ul className="ops-older" aria-label="Older accounts">
          {list.rows.map((row) => (
            <OlderRow
              key={row.profileId}
              row={row}
              manage={manage}
              poster={poster}
              onOffer={() => {
                setOutcome(null);
                setOffering(row);
              }}
              onWithdraw={(moveId, reason) =>
                act(
                  `${PATH}/${row.profileId}/offer/${moveId}/withdraw`,
                  reason,
                  `The offer to @${row.handle} has been taken back.`,
                )
              }
            />
          ))}
        </ul>
      )}
    </>
  );
  const closed = list?.open === false && (
    <>
      “Moving older accounts to You collect” and “You collect” both have to be
      on. <Link href="/ops/switches">See the switches</Link>
    </>
  );
  const Look = poster ? PosterLook : TodaysLook;
  return (
    <Look
      list={list}
      failed={failed}
      closed={closed}
      outcome={outcome && <ActionOutcome outcome={outcome} />}
      onRetry={load}
    >
      {body}
    </Look>
  );
}

interface LookProps {
  list: OpsOlderAccounts | null;
  failed: boolean;
  /** Why nobody can be offered a move, when nobody can. */
  closed: ReactNode;
  outcome: ReactNode;
  onRetry: () => Promise<void>;
  /** The offer being written and the list, once read. */
  children: ReactNode;
}

/** The admin as it is with both the poster and the redesign off. */
function TodaysLook({
  list,
  failed,
  closed,
  outcome,
  onRetry,
  children,
}: LookProps) {
  return (
    <section className="dashboard-section ops-page-body">
      <h1>Older accounts</h1>
      <p>{SAY}</p>
      {failed && (
        <LoadFailed
          dense
          title="Couldn’t load the older accounts"
          onRetry={onRetry}
        >
          Your role may not include them, or the connection failed.
        </LoadFailed>
      )}
      {closed && (
        <Slip dense tone="waiting" title={CLOSED}>
          {closed}
        </Slip>
      )}
      {outcome}
      {!list && !failed && <Skeleton label="Loading the older accounts" />}
      {children}
    </section>
  );
}

function PosterLook({
  list,
  failed,
  closed,
  outcome,
  onRetry,
  children,
}: LookProps) {
  return (
    <div className="dp ops-now ops-money-poster">
      <PosterHead
        title="Older accounts"
        chip="Older accounts"
        hi={HI}
        big={
          <GiantCount value={listCount(list ? list.total : null)} label={HI} />
        }
        say={{ text: SAY, highlight: 'an older account' }}
        sticker={{ kind: 'coin', tilt: 12, symbol: '₦' }}
      />
      {(failed || closed) && (
        <div className="ops-banners">
          {failed && (
            <Banner icon="info" title="Couldn’t load the older accounts">
              Your role may not include them, or the connection failed.{' '}
              <button
                type="button"
                className="ops-link"
                onClick={() => void onRetry()}
              >
                Try again
              </button>
            </Banner>
          )}
          {closed && (
            <Banner icon="info" title={CLOSED}>
              {closed}
            </Banner>
          )}
        </div>
      )}
      {outcome}
      {!list && !failed && (
        <p className={MUTE} role="status">
          Loading the older accounts
        </p>
      )}
      {list && (
        <OpsCard
          title="Everyone on one"
          right={<span className={MUTE}>{list.rows.length} showing</span>}
        >
          {children}
        </OpsCard>
      )}
    </div>
  );
}

function OlderRow({
  row,
  manage,
  poster,
  onOffer,
  onWithdraw,
}: {
  row: OpsOlderAccount;
  manage: boolean;
  poster: boolean;
  onOffer: () => void;
  onWithdraw: (moveId: string, reason: string) => Promise<string | null>;
}) {
  const line = olderAccountLine(row);
  const { offer } = row;
  const offerButton = {
    'aria-label': `Offer a move: @${row.handle}`,
    onClick: onOffer,
  };
  return (
    <li data-testid="older-account" data-kind={line.kind}>
      <div>
        <b>{row.name}</b>
        <span className={MUTE}>@{row.handle}</span>
      </div>
      <span>
        {line.text}
        {line.kind === 'waiting' && (
          <>
            {'. '}
            <Link href="/ops/approvals">See it in Approvals</Link>
          </>
        )}
      </span>
      {manage &&
        line.kind === 'can' &&
        (poster ? (
          <button
            type="button"
            className="dp-pill ops-pill-chip ops-pill-sm"
            {...offerButton}
          >
            Offer a move
          </button>
        ) : (
          <Button variant="secondary" {...offerButton}>
            Offer a move
          </Button>
        ))}
      {manage && offer && (
        <ReasonAction
          open="Withdraw offer"
          field={`Why take back the offer to @${row.handle}?`}
          submit="Withdraw offer"
          variant="quiet"
          onSubmit={(reason) => onWithdraw(offer.id, reason)}
        />
      )}
    </li>
  );
}

function Offer({
  row,
  onSend,
  onCancel,
}: {
  row: OpsOlderAccount;
  onSend: (reason: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  return (
    <section
      className="ops-older__offer"
      aria-labelledby="ops-older-offer"
      data-testid="older-offer"
    >
      <h3 id="ops-older-offer">Offer @{row.handle} a move to You collect?</h3>
      <ul>
        <li>They decide. Nothing changes until they add their bank account.</li>
        <li>Any money on the older account goes with them, by itself.</li>
        <li>It can’t be undone after they accept.</li>
      </ul>
      <p className="ops-hint">
        A second person must approve before they see it.
      </p>
      <ReasonAction
        open="Offer a move"
        field={`Why offer @${row.handle} a move?`}
        submit="Ask for approval"
        startOpen
        onSubmit={onSend}
        onCancel={onCancel}
      />
    </section>
  );
}
