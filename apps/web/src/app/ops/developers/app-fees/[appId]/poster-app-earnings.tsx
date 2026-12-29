'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { koboWords, type OpsAppEarnings } from '@tipme/contracts';
import { Slip } from '@tipme/ui';
import { DevelopersTabs } from '@/components/ops/developers-tabs';
import {
  GiantNaira,
  OpsCard,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
import {
  ledgerLineWords,
  withdrawnMinor,
} from '@/lib/developers/ops-app-fee-words';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { loadAppEarnings } from '@/lib/ops-developers-api';
import { LockedPage } from '../../developers-poster-parts';

// Ops → Developers → App fees → one app (public API step 9, board F10): what TipMe owes the app,
// line by line from its app_payable ledger account. Lines need collect.view, as You collect money
// screens do. No staff action moves App earnings here. A staff refund writes no app_payable entry
// (the fee is kept); round 4 reads it from the refund, a ₦0 "app fee kept" line, as the board draws.

const STICKER = { kind: 'heart', tilt: -10 } as const;

const naira = (minor: string) =>
  minor.startsWith('-') ? `−${koboWords(minor.slice(1))}` : koboWords(minor);

export function PosterAppEarnings({ appId }: { appId: string }) {
  const access = useOpsAccess();
  const allowed =
    can(access, 'developers.view') || can(access, 'developers.manage');
  const [data, setData] = useState<OpsAppEarnings | null>(null);
  const [failed, setFailed] = useState<'gone' | 'error' | null>(null);
  const [round, setRound] = useState(0);
  const reload = useCallback(() => setRound((n) => n + 1), []);
  useEffect(() => {
    if (!allowed) return;
    let live = true;
    void loadAppEarnings(appId).then((r) => {
      if (!live) return;
      setFailed(r.ok ? null : r.status === 404 ? 'gone' : 'error');
      setData(r.ok ? r.data : null);
    });
    return () => {
      live = false;
    };
  }, [allowed, appId, round]);

  if (!allowed)
    return <LockedPage title="App fees" chip="App fees" sticker={STICKER} />;

  const name = data?.app.name ?? 'App';
  const owner = data?.app.ownerHandle
    ? `@${data.app.ownerHandle}`
    : 'the owner';
  const lines = data?.lines ?? null;
  const takenBack =
    lines?.filter((l) => l.kind === 'chargeback' || l.kind === 'dispute')
      .length ?? 0;

  return (
    <div className="dp ops-now ops-platform-poster ops-dev-poster">
      <PosterHead
        title={`App fees · ${name}`}
        chip={`App fees · ${name}`}
        hi="App earnings ready:"
        big={
          <GiantNaira
            minor={
              data
                ? data.belowZero
                  ? data.balanceMinor
                  : data.totals.readyMinor
                : null
            }
            label="App earnings ready:"
          />
        }
        say={
          !data
            ? null
            : data.belowZero
              ? {
                  text: 'Below zero after a chargeback. Its withdrawals are held until new fees cover it.',
                  highlight: 'are held',
                }
              : {
                  text: `Owed to ${owner} for ${name}. Apart from ${owner}’s tips.`,
                  highlight: name,
                }
        }
        sticker={STICKER}
      />
      <DevelopersTabs />
      {failed === 'error' && (
        <p role="alert" className="ops-error">
          <strong>App earnings didn’t load.</strong>{' '}
          <button type="button" className="ops-link" onClick={reload}>
            Try again
          </button>
        </p>
      )}
      {failed === 'gone' && (
        <div className="ops-dps-page ops-today">
          <Slip tone="neutral" title="No such app" dense>
            <Link className="ops-link" href="/ops/developers/app-fees">
              Back to App fees
            </Link>
          </Slip>
        </div>
      )}
      {!data && !failed && (
        <p className="ops-mute" role="status">
          Loading app earnings
        </p>
      )}
      {data?.belowZero && (
        <div className="ops-dps-page ops-today">
          <Slip tone="error" title="Money issue: balance below zero" dense>
            It closes on its own when new fees bring it back to zero.
            Withdrawals refuse BALANCE_BELOW_ZERO meanwhile.{' '}
            {data.issueId && (
              <Link className="ops-link" href={`/ops/issues/${data.issueId}`}>
                Open the issue
              </Link>
            )}
          </Slip>
        </div>
      )}
      {data && (
        <div className="ops-grid">
          <div className="ops-c7">
            <OpsCard title="Ledger lines">
              {lines === null ? (
                <p className="ops-mute">
                  Ledger lines need collect.view, as You collect money screens
                  do.
                </p>
              ) : lines.length === 0 ? (
                <p className="ops-mute">No lines yet.</p>
              ) : (
                <div
                  className="ops-ot"
                  tabIndex={0}
                  role="group"
                  aria-label="Lines for this app"
                >
                  <table aria-label="app_payable for this app, newest first">
                    <thead>
                      <tr>
                        <th scope="col">When</th>
                        <th scope="col">What</th>
                        <th scope="col" className="ops-num">
                          Amount
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((line, i) => {
                        const w = ledgerLineWords(line);
                        return (
                          <tr
                            key={`${line.at}-${i}`}
                            className={w.bad ? 'ops-bad' : undefined}
                          >
                            <td>{when(line.at)}</td>
                            <td>{w.what}</td>
                            <td className="ops-num">
                              <span
                                className={`money${w.bad ? ' ops-neg' : ''}`}
                              >
                                {w.amount}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </OpsCard>
          </div>
          <div className="ops-c5">
            <OpsCard title="Totals">
              <dl className="ops-kv">
                <div>
                  <dt>Ready</dt>
                  <dd className="money">
                    {naira(
                      data.belowZero
                        ? data.balanceMinor
                        : data.totals.readyMinor,
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Waiting</dt>
                  <dd className="money">{naira(data.totals.waitingMinor)}</dd>
                </div>
                <div>
                  <dt>Held (disputes)</dt>
                  <dd className="money">{naira(data.totals.heldMinor)}</dd>
                </div>
                {lines && (
                  <>
                    <div>
                      <dt>Withdrawn so far</dt>
                      <dd className="money">{naira(withdrawnMinor(lines))}</dd>
                    </div>
                    <div>
                      <dt>Chargebacks (fees back)</dt>
                      <dd>{takenBack}</dd>
                    </div>
                  </>
                )}
              </dl>
            </OpsCard>
          </div>
        </div>
      )}
    </div>
  );
}
