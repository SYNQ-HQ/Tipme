'use client';
import {
  useCallback,
  useEffect,
  useId,
  useState,
  type CSSProperties,
} from 'react';
import type {
  AppEarningsView,
  AppEarningsWithdrawal,
  AppFeeLine,
  AppFeeLinePage,
} from '@tipme/contracts';
import { useHold } from '@/app/dashboard/use-hold';
import { PosterSheet } from '../../poster-sheet';
import { formatNaira } from '@/lib/demo-amount';
import { apiDownload } from '@/lib/session-client';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import {
  appWithdrawFigures,
  appWithdrawRefusal,
  earningsState,
  feeLineNet,
  feeLineState,
  feeLineWhen,
} from '@/lib/developers/app-earnings-words';
import {
  APP_WITHDRAW_UNSURE,
  appWithdrawAmountChosen,
  appWithdrawAnswered,
  appWithdrawKey,
} from '@/lib/developers/app-withdraw-try';
import {
  Card,
  Failed,
  Field,
  Icon,
  LoadingCard,
  Pill,
  Slip,
  Stamp,
  Tag,
} from '../parts';
import type { TagTone } from '@/lib/developers/developer-words';

// Boards F2 (App earnings), F3 (Withdraw App earnings) and F4 (fees, tip by tip), public API
// step 9. App earnings are the app's own fees on top of tips, never added to the owner's tips.
// The owner, 21 Dec 2026: "move app fees like tip shares": each fee moves to the owner's own
// account once its tip's wait is over, and Withdraw (F3) is a normal payout from there, debiting
// only App earnings, with the ₦50 withdrawal fee and the ₦2,000 smallest withdrawal. Processing
// on the fee shows as "Ops rate" (set by TipMe).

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

const bankText = (bank: { name: string; last4: string }) =>
  `${bank.name} ••••${bank.last4}`;

type Step =
  | { at: 'amount'; error: string | null }
  | { at: 'sending'; amountMinor: string }
  | { at: 'sent'; done: AppEarningsWithdrawal }
  | { at: 'below' }
  | { at: 'returned' };

/**
 * F3: Withdraw opens the sheet (amount, what arrives, the bank, Hold to withdraw). Below zero it
 * opens the refusal slip instead; nothing is sent. "On its way" shows only once the payout started.
 */
function Withdraw({
  clientId,
  appName,
  view,
  onSent,
}: {
  clientId: string;
  appName: string;
  view: AppEarningsView;
  onSent: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState('');
  const [step, setStep] = useState<Step>({ at: 'amount', error: null });
  // A try nobody could confirm: the figures behind the sheet are read again when it closes.
  const [unsure, setUnsure] = useState(false);
  const id = useId();
  const figures = appWithdrawFigures(typed, view);
  const bank = view.payout.bank;
  const busy = step.at === 'sending';
  const canHold =
    open &&
    step.at === 'amount' &&
    figures.arrivesMinor !== null &&
    bank !== null;

  const start = () => {
    setTyped('');
    setUnsure(false);
    setStep(
      view.belowZero
        ? { at: 'below' }
        : view.returned
          ? { at: 'returned' }
          : { at: 'amount', error: null },
    );
    setOpen(true);
  };
  const close = () => {
    if (busy) return;
    if (step.at === 'sent' || unsure) onSent();
    setOpen(false);
  };
  const send = async () => {
    const amountMinor = figures.amountMinor;
    if (!amountMinor || figures.arrivesMinor === null) return;
    setStep({ at: 'sending', amountMinor });
    const r = await developerAppsApi.withdrawEarnings(
      clientId,
      amountMinor,
      appWithdrawKey(clientId),
    );
    const answer = appWithdrawAnswered(clientId, r);
    if (r.ok) return setStep({ at: 'sent', done: r.data });
    if (answer === 'unsure' || r.code === 'IDEMPOTENCY_CONFLICT')
      setUnsure(true);
    if (answer === 'unsure')
      return setStep({ at: 'amount', error: APP_WITHDRAW_UNSURE });
    const words = appWithdrawRefusal(r.code);
    if (words === 'below') return setStep({ at: 'below' });
    setStep({ at: 'amount', error: words });
  };
  const { attach, holding, handlers } = useHold(() => void send(), canHold, {
    keys: 'hold',
  });

  return (
    <span className="dpa-wd">
      <button type="button" className="dpd-pill p" onClick={start}>
        Withdraw
      </button>
      <PosterSheet
        open={open}
        onClose={close}
        busy={busy}
        title={
          step.at === 'sent'
            ? 'On its way'
            : step.at === 'returned'
              ? 'It came back'
              : 'Withdraw App earnings'
        }
        testId="dpa-withdraw-sheet"
      >
        {step.at === 'returned' && view.returned && (
          <Slip
            tone="error"
            title={
              <>
                Your bank sent the{' '}
                <span className="money">
                  {formatNaira(view.returned.amountMinor)}
                </span>{' '}
                back
              </>
            }
            actions={
              <>
                <Pill tone="k" sm href="/dashboard/settings#get-paid">
                  Check my bank
                </Pill>
                <Pill
                  tone="ghost"
                  sm
                  onClick={() => setStep({ at: 'amount', error: null })}
                >
                  Try again
                </Pill>
              </>
            }
          >
            It’s in App earnings again, and the{' '}
            <span className="money">
              {formatNaira(view.withdrawalFeeMinor)}
            </span>{' '}
            fee was returned. Check the bank on your TipMe account, then try
            again.
          </Slip>
        )}
        {step.at === 'below' && (
          <Slip
            tone="error"
            title="Withdrawals wait while App earnings are below zero"
            actions={
              <Pill tone="k" sm onClick={close}>
                OK
              </Pill>
            }
          >
            You’re{' '}
            <span className="money">
              {formatNaira(view.balanceMinor.replace(/^-/, ''))}
            </span>{' '}
            below zero after a chargeback. New fees fill it first; then Withdraw
            opens again.
          </Slip>
        )}
        {step.at === 'sent' && (
          <>
            <div className="dpa-done" role="status">
              <span className="dpa-stamp">SENT</span>
              <p className="dpd-p">
                <b>
                  <span className="money">
                    {formatNaira(step.done.arrivesMinor)}
                  </span>{' '}
                  is on its way to {bankText(step.done.bank)}.
                </b>{' '}
                Most arrive within minutes. We say “Paid” only when the bank
                confirms.
              </p>
            </div>
            <dl className="dpd-kv">
              <div>
                <dt>Withdrew</dt>
                <dd className="money">{formatNaira(step.done.amountMinor)}</dd>
              </div>
              <div>
                <dt>Fee</dt>
                <dd className="money">{formatNaira(step.done.feeMinor)}</dd>
              </div>
              <div>
                <dt>Reference</dt>
                <dd>
                  <span className="dpd-mono">po_{step.done.reference}</span>
                </dd>
              </div>
              <div>
                <dt>From</dt>
                <dd>App earnings, {appName}</dd>
              </div>
            </dl>
            <div className="dpd-btns">
              <Pill tone="k" onClick={close}>
                Done
              </Pill>
            </div>
          </>
        )}
        {(step.at === 'amount' || step.at === 'sending') && (
          <>
            <Field
              id={`${id}-amt`}
              label="Amount"
              error={figures.error ?? undefined}
              hint={
                figures.error ? undefined : (
                  <>
                    Ready:{' '}
                    <span className="money">
                      {formatNaira(view.readyMinor)}
                    </span>
                    . Smallest withdrawal{' '}
                    <span className="money">
                      {formatNaira(view.minimumMinor)}
                    </span>
                    .
                  </>
                )
              }
            >
              {(control) => (
                <span className="dpa-unit">
                  <b className="money">₦</b>
                  <input
                    {...control}
                    inputMode="numeric"
                    autoComplete="off"
                    value={typed}
                    disabled={busy}
                    onChange={(event) => {
                      appWithdrawAmountChosen(clientId);
                      setTyped(event.target.value);
                    }}
                  />
                </span>
              )}
            </Field>
            <div className="dpa-ex">
              <div className="dpa-exrow">
                <span>You withdraw</span>
                <b className="money">
                  {figures.amountMinor ? formatNaira(figures.amountMinor) : '—'}
                </b>
              </div>
              <div className="dpa-exrow">
                <span>Withdrawal fee</span>
                <b className="money">{formatNaira(view.withdrawalFeeMinor)}</b>
              </div>
              <div className="dpa-exrow tot">
                <span>Arrives in your bank</span>
                <b className="money">
                  {figures.arrivesMinor
                    ? formatNaira(figures.arrivesMinor)
                    : '—'}
                </b>
              </div>
            </div>
            {bank && (
              <div className="dpa-bank">
                <Icon name="bank" />
                <span>
                  <b>{bankText(bank)}</b>
                  <small>
                    {bank.accountName} · the bank on your TipMe account
                  </small>
                </span>
              </div>
            )}
            {step.at === 'amount' && step.error && (
              <Slip tone="error" alert>
                {step.error}
              </Slip>
            )}
            <div className="dpd-btns">
              {busy ? (
                <button
                  type="button"
                  className="dpd-pill p"
                  aria-busy="true"
                  disabled
                >
                  Sending
                </button>
              ) : (
                <button
                  ref={attach}
                  type="button"
                  className="dpd-pill p dpa-hold"
                  aria-label={
                    figures.amountMinor
                      ? `Press and hold to withdraw ${formatNaira(figures.amountMinor)}`
                      : 'Press and hold to withdraw'
                  }
                  disabled={!canHold}
                  {...handlers}
                >
                  <span>Hold to withdraw</span>
                </button>
              )}
              {!busy && (
                <Pill tone="ghost" onClick={close}>
                  Cancel
                </Pill>
              )}
            </div>
            {/* Always mounted, its room kept: a line appearing mid-hold would move the bottom
                sheet's button out from under the finger and drop the hold. */}
            <p className="dpd-status dpa-wstatus" role="status">
              {holding ? 'Keep holding…' : null}
              {step.at === 'sending' && bank ? (
                <span>
                  Sending{' '}
                  <span className="money">{formatNaira(step.amountMinor)}</span>{' '}
                  to {bankText(bank)}. You can close this; we’ll tell you when
                  it lands.
                </span>
              ) : null}
            </p>
          </>
        )}
      </PosterSheet>
    </span>
  );
}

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
  appName,
  head,
}: {
  clientId: string;
  appName: string;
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
          acts: (
            <Withdraw
              clientId={clientId}
              appName={appName}
              view={view}
              onSent={() => void reload()}
            />
          ),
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
          acts: (
            <Withdraw
              clientId={clientId}
              appName={appName}
              view={view}
              onSent={() => void reload()}
            />
          ),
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
        acts: (
          <Withdraw
            clientId={clientId}
            appName={appName}
            view={view}
            onSent={() => void reload()}
          />
        ),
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
