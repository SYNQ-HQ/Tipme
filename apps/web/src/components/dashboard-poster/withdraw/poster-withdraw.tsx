'use client';
import Link from 'next/link';
import { useRef, useState, type ReactNode } from 'react';
import { useWithdraw } from '@/app/dashboard/withdraw/use-withdraw';
import { useOnline } from '@/components/use-online';
import { posterWithdrawPhase, withdrawChip } from '@/lib/poster-withdraw';
import { Chip } from '../chip';
import { Pill } from '../pill';
import { AmountPanel, WithdrawOutcome } from './amount-panel';
import { ConfirmSheet } from './confirm-sheet';
import { WithdrawLower } from './lower';
import { StatePanel } from './state-panel';

/**
 * The poster Withdraw behind the dashboard_poster switch (plan 2026-12-12-dashboard-withdraw-
 * fidelity): the reference's #/withdraw on the purple scene. Presentation only: every read, every
 * rule and the one request come from useWithdraw(), the hook today's Withdraw page calls too.
 */
export function PosterWithdraw({ pilotNotice }: { pilotNotice?: ReactNode }) {
  const model = useWithdraw();
  const online = useOnline();
  const [confirming, setConfirming] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const { balance, collect, collecting, onItsWay, latest, derived } = model;
  const phase = posterWithdrawPhase({
    balanceFailed: balance.error === 'load',
    collectFailed: model.collectFailed,
    summaryRead: balance.data !== null,
    collectKnown: model.collectKnown,
    collecting: collect !== null && collecting,
    collectComing: collect !== null && onItsWay !== null,
    quoteSettled: Boolean(latest.data || latest.error || latest.needsCheck),
    readyWithMoney: derived?.readyWithMoney ?? false,
  });

  return (
    <div className="dp dpw">
      <section className="dpw-hd" aria-labelledby="dpw-hi">
        <Chip>{withdrawChip(derived?.firstNote ?? null)}</Chip>
        <h1 id="dpw-hi" className="dp-hi">
          Send it home.
        </h1>
      </section>
      {phase === 'failed' ? (
        // SCREENS §16 failed, as Home's: a black scene block, one white pill and a way to tell us.
        <section className="dp-failed" aria-labelledby="dpw-failed">
          <h2 id="dpw-failed">That didn’t load.</h2>
          <div className="dp-failed-acts">
            <Pill
              tone="white"
              // Today's retry: the balance when it failed, else the You collect read.
              onClick={() =>
                void (balance.error === 'load'
                  ? balance.reload()
                  : model.reloadCollect())
              }
            >
              Try again
            </Pill>
            <Link className="dp-failed-link" href="/dashboard/help">
              Tell us
            </Link>
          </div>
        </section>
      ) : phase === 'loading' ? (
        // The frame at once, never a skeleton (SCREENS §16 loading).
        <div className="dpw-main" aria-busy="true">
          <p className="dpw-label">How much?</p>
          <div className="dpw-amt" aria-hidden="true">
            <span>₦</span>
          </div>
        </div>
      ) : (
        <>
          <WithdrawOutcome model={model} />
          {phase === 'amount' ? (
            <AmountPanel
              model={model}
              pilotNotice={pilotNotice}
              online={online}
              onContinue={() => setConfirming(true)}
              fieldRef={field}
            />
          ) : (
            <StatePanel model={model} phase={phase} pilotNotice={pilotNotice} />
          )}
          <WithdrawLower model={model} />
          <ConfirmSheet
            open={confirming && phase === 'amount'}
            onClose={() => setConfirming(false)}
            model={model}
            online={online}
            onSent={() => {}}
            onBlocked={() => field.current?.focus()}
          />
        </>
      )}
    </div>
  );
}
