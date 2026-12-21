'use client';
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import type {
  AppEarningsView,
  AppFeeLine,
  AppFeeLinePage,
} from '@tipme/contracts';
import { formatNaira } from '@/lib/demo-amount';
import { apiDownload } from '@/lib/session-client';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import {
  earningsState,
  feeLineNet,
  feeLineState,
  feeLineWhen,
} from '@/lib/developers/app-earnings-words';
import {
  Card,
  Failed,
  Icon,
  LoadingCard,
  Pill,
  Slip,
  Stamp,
  Tag,
} from '../parts';
import type { TagTone } from '@/lib/developers/developer-words';

// Boards F2 (App earnings) and F4 (fees, tip by tip), public API step 9. App earnings are the
// app's own fees on top of tips, never added to the owner's tips. Withdraw (F3) shows but stays
// off with "Not open yet": the withdrawal waits on the owner's call (plan decision 6), so the
// sheet makes no money call. Processing on the fee shows as "Ops rate" (set by TipMe).

const Ops = ({ children = 'Ops rate' }: { children?: string }) => (
  <span className="dpa-ops">{children}</span>
);

type Load<T> =
  { state: 'loading' } | { state: 'failed' } | { state: 'ok'; data: T };

function useRead<T>(read: () => Promise<{ ok: boolean; data?: T }>) {
  const [load, setLoad] = useState<Load<T>>({ state: 'loading' });
  const run = useCallback(async () => {
    setLoad({ state: 'loading' });
    const r = await read();
    setLoad(
      r.ok && r.data ? { state: 'ok', data: r.data } : { state: 'failed' },
    );
  }, [read]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the loading state shows while the read runs
    void run();
  }, [run]);
  return { load, reload: run };
}

/** The giant naira (board g.big), in the money face; below zero gets its minus sign. */
function Big({ minor, label }: { minor: string; label: string }) {
  const minus = minor.startsWith('-');
  const text = `${minus ? '−' : ''}${formatNaira(minus ? minor.slice(1) : minor)}`;
  return (
    <div
      className={`dpd-count money dp-rl${minus ? ' dpa-neg' : ''}`}
      style={{ '--n': text.length } as CSSProperties}
      role="img"
      aria-label={`${label} ${text}`}
    >
      {text}
    </div>
  );
}

const Withdraw = () => (
  <span className="dpa-wd">
    <button type="button" className="dpd-pill p" disabled>
      Withdraw
    </button>
    <span className="dpa-later">Not open yet</span>
  </span>
);

function StateTag({ line }: { line: AppFeeLine }) {
  const tag = feeLineState(line.state);
  return tag.tone ? (
    <Tag tone={tag.tone as TagTone}>{tag.text}</Tag>
  ) : (
    <span className="dpd-tag">{tag.text}</span>
  );
}

function Latest({ app, lines }: { app: string; lines: AppFeeLine[] }) {
  return (
    <Card title="Latest fees">
      <div className="dpd-gt">
        <table>
          <caption>
            Your fee before processing (<Ops />)
          </caption>
          <thead>
            <tr>
              <th>When</th>
              <th>Tip to</th>
              <th className="r">Tip</th>
              <th className="r">Your fee</th>
              <th>State</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.tip || line.at}>
                <td className="lead" data-label="When">
                  <time dateTime={line.at}>{feeLineWhen(line.at)}</time>
                </td>
                <td data-label="Tip to">@{line.handle}</td>
                <td className="r money" data-label="Tip">
                  {formatNaira(line.tipMinor)}
                </td>
                <td className="r money" data-label="Your fee">
                  <b>{formatNaira(line.feeMinor)}</b>
                </td>
                <td data-label="State">
                  <StateTag line={line} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="dpd-btns" style={{ marginTop: 12 }}>
        <Pill
          tone="ghost"
          sm
          href={`${developerHref.app(app, 'earnings')}&view=fees`}
        >
          Every fee, tip by tip
        </Pill>
      </div>
    </Card>
  );
}

function Stamps({ view }: { view: AppEarningsView }) {
  return (
    <>
      <Stamp
        label="Waiting"
        value={<span className="money">{formatNaira(view.waitingMinor)}</span>}
      />
      <Stamp
        label="Held"
        value={<span className="money">{formatNaira(view.heldMinor)}</span>}
      />
      {view.belowZero && (
        <Stamp
          label="Below zero"
          value={
            <span className="money dpa-neg">
              −{formatNaira(view.balanceMinor.slice(1))}
            </span>
          }
        />
      )}
    </>
  );
}

/** F2: App earnings for one app. `head` draws the app's head with the giant thing given. */
export function AppEarnings({
  clientId,
  head,
}: {
  clientId: string;
  head: (parts: {
    big?: React.ReactNode;
    say?: React.ReactNode;
    acts?: React.ReactNode;
    stamps?: React.ReactNode;
  }) => React.ReactNode;
}) {
  const read = useCallback(
    () => developerAppsApi.earnings(clientId),
    [clientId],
  );
  const { load, reload } = useRead<AppEarningsView>(read);
  if (load.state === 'loading')
    return (
      <>
        {head({})}
        <LoadingCard label="Loading app earnings" />
      </>
    );
  if (load.state === 'failed')
    return (
      <>
        {head({})}
        <Failed
          title="App earnings didn’t load."
          onRetry={() => void reload()}
        />
      </>
    );
  const view = load.data;
  const state = earningsState(view);
  const ready = <Big minor={view.readyMinor} label="Ready to withdraw:" />;
  if (state === 'closed')
    return (
      <div className="dpa-short">
        {head({
          big: (
            <div
              className="dpd-word dp-rl"
              style={{ '--n': 8 } as CSSProperties}
            >
              Not yet.
            </div>
          ),
          say: (
            <>
              App fees <em>aren’t open</em> on TipMe yet. When they are, what
              your app earns shows here, apart from your tips.
            </>
          ),
        })}
        <Card title="What happens then">
          <ul className="dpa-check">
            <li>
              <Icon name="check" />
              <span>
                <b>Your fee on top of tips</b>Only for people who connected your
                app and saw the fee.
              </span>
            </li>
            <li>
              <Icon name="check" />
              <span>
                <b>Its own balance</b>Never mixed with your tips. Its own
                Withdraw.
              </span>
            </li>
            <li>
              <Icon name="check" />
              <span>
                <b>Same withdrawal fee</b>
                <span className="money">₦50</span> a withdrawal, as tips.
              </span>
            </li>
          </ul>
        </Card>
      </div>
    );
  if (state === 'empty')
    return (
      <div className="dpa-short">
        {head({
          big: ready,
          say: (
            <>
              No fees yet. They start <em>with the first tip</em> through your
              app to someone who allowed your fee.
            </>
          ),
          stamps: <Stamps view={view} />,
        })}
        <Card title="Not getting fees?">
          <ul className="dpa-steps">
            <li>Set a fee in Settings.</li>
            <li>People connect your app and allow it.</li>
            <li>Fees go only on tips where TipMe collects for the person.</li>
          </ul>
        </Card>
      </div>
    );
  const latest = <Latest app={clientId} lines={view.latest} />;
  if (state === 'below') {
    const cause = view.belowZeroCause;
    const owed = formatNaira(view.balanceMinor.slice(1));
    return (
      <>
        {head({
          big: ready,
          say: (
            <>
              A chargeback took back fees you’d already withdrawn. Withdrawals
              wait <em>until new fees cover it</em>.
            </>
          ),
          acts: <Withdraw />,
          stamps: <Stamps view={view} />,
        })}
        <Slip
          tone="error"
          title={
            <>
              Below zero by <span className="money">{owed}</span>
            </>
          }
        >
          {cause ? (
            <>
              A bank took back a{' '}
              <span className="money">{formatNaira(cause.tipAmountMinor)}</span>{' '}
              tip to @{cause.handle} on{' '}
              {feeLineWhen(cause.at).replace(/, \d\d:\d\d$/, '')}, with your{' '}
              <span className="money">{formatNaira(cause.feeMinor)}</span>{' '}
              fee.{' '}
            </>
          ) : null}
          New fees fill this first. You don’t need to pay anything in.
        </Slip>
        <div style={{ height: 10 }} />
        {latest}
      </>
    );
  }
  if (!view.payout.ready)
    return (
      <>
        {head({
          big: ready,
          say: (
            <>
              Before your first withdrawal TipMe checks <em>who you are</em>,
              once, as for tips.
            </>
          ),
          acts: (
            <Pill tone="p" href="/dashboard/withdraw">
              Check who I am
            </Pill>
          ),
          stamps: <Stamps view={view} />,
        })}
        <Slip tone="unsure" title="One check before the first withdrawal">
          The same check as your tips: your name against your bank account. If
          you’ve done it for tips, it counts here.
        </Slip>
        <div style={{ height: 10 }} />
        {latest}
      </>
    );
  if (state === 'held' && view.held)
    return (
      <>
        {head({
          big: ready,
          say: (
            <>
              One fee is <em>held</em> while a supporter’s bank looks at a tip.
            </>
          ),
          acts: <Withdraw />,
          stamps: <Stamps view={view} />,
        })}
        <Slip
          tone="waiting"
          title={
            <>
              Held:{' '}
              <span className="money">{formatNaira(view.held.feeMinor)}</span>{' '}
              from a tip to @{view.held.handle}
            </>
          }
        >
          The supporter’s bank is checking the payment. If the tip stands, the
          fee comes back to Ready. If it’s taken back, so is the fee.
        </Slip>
        <div style={{ height: 10 }} />
        {latest}
      </>
    );
  return (
    <>
      {head({
        big: ready,
        say: (
          <>
            What your app earned <em>on top of tips</em>, kept apart from your
            own tips.
          </>
        ),
        acts: <Withdraw />,
        stamps: <Stamps view={view} />,
      })}
      <div className="dpa-grid">
        <div>{latest}</div>
        <div>
          <Card title="How it works">
            <ul className="dpa-check">
              <li>
                <Icon name="check" />
                <span>
                  <b>Waiting, then Ready</b>A fee is ready when the tip it came
                  with is released to the person tipped.
                </span>
              </li>
              <li>
                <Icon name="check" />
                <span>
                  <b>Refunds</b>If TipMe refunds a tip, you keep your fee, as
                  TipMe keeps its own.
                </span>
              </li>
              <li>
                <Icon name="check" />
                <span>
                  <b>Chargebacks</b>If a bank takes a tip back, your fee goes
                  back too.
                </span>
              </li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}

/** F4: every fee, tip by tip, with a refunded or taken-back tip's sheet-free line. */
export function AppFeeLines({
  clientId,
  head,
}: {
  clientId: string;
  head: (parts: { say?: React.ReactNode }) => React.ReactNode;
}) {
  const [lines, setLines] = useState<AppFeeLine[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [state, setState] = useState<'loading' | 'failed' | 'ok' | 'more'>(
    'loading',
  );
  const page = useCallback(
    async (cursor: string | null) => {
      setState(cursor ? 'more' : 'loading');
      const r = await developerAppsApi.earningsFees(clientId, cursor);
      if (!r.ok) return setState('failed');
      const data = r.data as AppFeeLinePage;
      setLines((old) => (cursor ? [...old, ...data.lines] : data.lines));
      setNext(data.nextCursor);
      setState('ok');
    },
    [clientId],
  );
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the loading state shows while the first page loads
    void page(null);
  }, [page]);
  const say = (
    <>
      Your fee on each tip, what processing takes from it, and{' '}
      <em>what you get</em>.
    </>
  );
  if (state === 'loading')
    return (
      <>
        {head({ say })}
        <LoadingCard label="Loading fees" />
      </>
    );
  if (state === 'failed' && lines.length === 0)
    return (
      <>
        {head({ say })}
        <Failed
          title="Your fees didn’t load."
          onRetry={() => void page(null)}
        />
      </>
    );
  if (lines.length === 0)
    return (
      <div className="dpa-short">
        {head({ say })}
        <Card label="Fees">
          <div className="dpa-empty">
            <b>No fees yet.</b>
            <p className="dpd-p">
              Each tip through your app that carries your fee shows here, with
              its tip and its state.
            </p>
          </div>
        </Card>
      </div>
    );
  return (
    <>
      {head({ say })}
      <Card label="Fees">
        <div className="dpd-gt">
          <table>
            <caption>
              Newest first. Processing is taken from your fee at the rate TipMe
              sets (<Ops />
              ).
            </caption>
            <thead>
              <tr>
                <th>When</th>
                <th>Tip</th>
                <th className="r">Tip amount</th>
                <th className="r">Your fee</th>
                <th className="r">Processing</th>
                <th className="r">You get</th>
                <th>State</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => {
                const net = feeLineNet(line);
                return (
                  <tr key={line.tip || line.at}>
                    <td className="lead" data-label="When">
                      <time dateTime={line.at}>{feeLineWhen(line.at)}</time>
                    </td>
                    <td data-label="Tip">
                      @{line.handle}
                      {line.tip && (
                        <small className="dpa-tipid">{line.tip}</small>
                      )}
                    </td>
                    <td className="r money" data-label="Tip amount">
                      {formatNaira(line.tipMinor)}
                    </td>
                    <td className="r money" data-label="Your fee">
                      <b>{formatNaira(line.feeMinor)}</b>
                    </td>
                    <td className="r" data-label="Processing">
                      <Ops />
                    </td>
                    <td className="r money" data-label="You get">
                      {net.minus ? (
                        <b className="dpa-neg">−{formatNaira(net.minor)}</b>
                      ) : (
                        <>
                          {formatNaira(line.feeMinor)} − <Ops />
                        </>
                      )}
                    </td>
                    <td data-label="State">
                      <StateTag line={line} />
                      {line.state === 'refunded' && (
                        <small className="dpa-why">
                          TipMe refunded the supporter. Refunds keep app fees,
                          as TipMe keeps its own.
                        </small>
                      )}
                      {line.state === 'charged_back' && (
                        <small className="dpa-why">
                          The supporter’s bank took the payment back: −
                          <span className="money">
                            {formatNaira(net.minor)}
                          </span>{' '}
                          from App earnings.
                        </small>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="dpd-btns" style={{ marginTop: 12 }}>
          <Pill
            tone="ghost"
            sm
            onClick={() => {
              const day = new Date().toISOString().slice(0, 10);
              void apiDownload(
                `/v1/me/developer/apps/${encodeURIComponent(clientId)}/earnings/fees.csv`,
                `tipme-app-fees-${day}.csv`,
              );
            }}
          >
            Download as CSV
          </Pill>
          {next && (
            <Pill
              tone="ghost"
              sm
              busy={state === 'more'}
              onClick={() => void page(next)}
            >
              Load more
            </Pill>
          )}
        </div>
      </Card>
    </>
  );
}
