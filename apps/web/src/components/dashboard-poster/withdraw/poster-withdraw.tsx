'use client';
import Link from 'next/link';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { MyAccount, WithdrawalRow } from '@tipme/contracts';
import { useWithdraw } from '@/app/dashboard/withdraw/use-withdraw';
import { useOnline } from '@/components/use-online';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { formatNaira } from '@/lib/demo-amount';
import {
  actWords,
  beatOf,
  LEAVING_MS,
  nextBeat,
  posterWithdrawPhase,
  withdrawChip,
  type ActBeat,
} from '@/lib/poster-withdraw';
import { apiFetch } from '@/lib/session-client';
import { bankLabel } from '@/lib/withdrawal-bank';
import { heldNext, heldReleased, withdrawalStates } from '@/lib/money-moments';
import { reducedMotion } from '../effects';
import { Banner } from '../banner';
import { Chip } from '../chip';
import { Pill } from '../pill';
import { AmountPanel, WithdrawOutcome } from './amount-panel';
import { PosterMoneyTotal } from './money-total';
import { burst } from './burst';
import { ConfirmSheet } from './confirm-sheet';
import { momentsOnNow } from '../device-prefs';
import { MoneyAct } from './money-act';
import { PosterToast } from './toast';
import { WithdrawLower } from './lower';
import { StatePanel } from './state-panel';
import { useBankHolder } from './use-bank-holder';

/** A withdrawal just asked for, as the money act follows it. */
type Act = {
  payoutId: string;
  status: string;
  amountMinor: bigint;
  receiveMinor: bigint;
  beforeMinor: bigint;
  bank: string;
  open: boolean;
  /** What the act shows: only ever moved on by nextBeat from the real beat. */
  shown: ActBeat;
  /** "Leaving TipMe" has had its moment (LEAVING_MS, or at once under reduced motion). */
  settled: boolean;
  /** The held act: a withdrawal released from its check, followed by heldNext. */
  held?: boolean;
};

/**
 * How long the held act holds each beat before the real one may move it on (reference holdAct:
 * "Released" at 2.8s, the landing at 6.2s). A timer only delays a beat; it never causes one.
 */
const HELD_MS: Partial<Record<ActBeat, number>> = { checking: 2800, way: 3400 };

const FINAL: readonly ActBeat[] = ['landed', 'partial', 'failed', 'reversed'];
/** Endings where "on its way" is no longer true (review I6). */
const NOT_ARRIVING: readonly ActBeat[] = ['partial', 'failed', 'reversed'];
const noSubscribe = () => () => {};

/**
 * The money act's state (plan Task 4): the beat follows the withdrawal's own row in the list (re-read
 * live on withdrawals.changed, and at once while one is in flight) or the request's answer before
 * it is listed. A timer only holds the first beat; it never moves the act past what the row says.
 * Closed early: a landing or a failure still on this page is said in a toast.
 */
function useMoneyAct(rows: WithdrawalRow[] | null) {
  const [act, setAct] = useState<Act | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const row = act
    ? (rows?.find((x) => x.payoutId === act.payoutId) ?? null)
    : null;
  const real = act ? beatOf(row, act.status) : null;
  const payoutId = act?.payoutId ?? null;

  // The leaving beat's moment, once per act; the held act's, once per beat.
  const heldBeat = act?.held ? act.shown : null;
  useEffect(() => {
    if (!payoutId) return;
    const ms = heldBeat ? (HELD_MS[heldBeat] ?? 0) : LEAVING_MS;
    const timer = window.setTimeout(
      () =>
        setAct((a) =>
          a && a.payoutId === payoutId ? { ...a, settled: true } : a,
        ),
      reducedMotion() ? 0 : ms,
    );
    return () => window.clearTimeout(timer);
  }, [payoutId, heldBeat]);

  // Moved on during render (React's "adjusting state when a prop changes"), from the real beat only.
  if (act && act.settled && real) {
    const shown = act.held
      ? heldNext(act.shown, real)
      : nextBeat(act.shown, real);
    // The held act waits again on each beat it reaches.
    if (shown !== act.shown) setAct({ ...act, shown, settled: !act.held });
  }

  // What reached the bank, from the row once it is listed (review I2), else the request's own figure.
  const settledMinor =
    row && act ? BigInt(row.amountMinor) : (act?.receiveMinor ?? BigInt(0));

  return { act, setAct, toast, setToast, real, settledMinor };
}

/**
 * The poster Withdraw behind the dashboard_poster switch (plan 2026-12-12-dashboard-withdraw-
 * fidelity): the reference's #/withdraw on the purple scene. Presentation only: every read, every
 * rule and the one request come from useWithdraw(), the hook today's Withdraw page calls too.
 */
export function PosterWithdraw({ pilotNotice }: { pilotNotice?: ReactNode }) {
  const model = useWithdraw();
  const holder = useBankHolder(model.collect);
  const online = useOnline();
  const [confirming, setConfirming] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  // The act closed by Try again: focus goes to the amount field, not Continue.
  const retrying = useRef(false);
  // Where the money starts and goes, as they were when the person confirmed.
  const confirmed = useRef<{ before: bigint; bank: string }>({
    before: BigInt(0),
    bank: '',
  });
  const { act, setAct, toast, setToast, real, settledMinor } = useMoneyAct(
    model.history.rows,
  );
  // The withdrawal_paid email goes only to a verified email (account-mail.ts mailOwner), so the
  // Landed line mentions the receipt email only for an account that has one (actWords).
  const [receiptEmailed, setReceiptEmailed] = useState(false);
  useEffect(() => {
    let live = true;
    void apiFetch<MyAccount>('/v1/me/account').then((result) => {
      if (live)
        setReceiptEmailed(
          result.ok && result.data.emailVerified && Boolean(result.data.email),
        );
    });
    return () => {
      live = false;
    };
  }, []);
  // Lite mode (MOTION §9): no coin flight, no burst. Read in the browser only.
  const lite = useSyncExternalStore(
    noSubscribe,
    () => readDashboardLite(window),
    () => false,
  );

  // A landing or failure after the act was closed, still on this page: a toast (and the burst).
  const shown = act?.shown ?? null;
  const actOpen = act?.open ?? false;
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (!act || actOpen || !shown || !FINAL.includes(shown)) return;
    if (told.current === act.payoutId) return;
    told.current = act.payoutId;
    if (shown === 'landed') {
      setToast(`${formatNaira(settledMinor)} landed in your bank`);
      if (!reducedMotion() && !lite && canvas.current) burst(canvas.current);
    } else
      setToast(actWords(shown, { amount: '', receive: '', bank: '' }).title);
  }, [act, actOpen, shown, lite, setToast, settledMinor]);
  const { balance, collect, collecting, onItsWay, latest, derived } = model;

  // Held, then released (MOTION §4; reference holdAct): a withdrawal seen being checked that the
  // list then shows moving on plays the held act, unless the act already follows it or another
  // act or the confirm sheet is open. Never on the first read.
  const rows = model.history.rows;
  const seenStates = useRef<Map<string, string> | null>(null);
  useEffect(() => {
    if (!rows) return;
    const released = heldReleased(
      seenStates.current,
      rows,
      act?.payoutId ?? null,
    );
    seenStates.current = withdrawalStates(rows);
    // Money moments turned off (Settings, On this device): the list alone says it moved on.
    if (!released || act?.open || confirming || !momentsOnNow()) return;
    const amount = BigInt(released.amountMinor);
    told.current = null;
    setAct({
      payoutId: released.payoutId,
      status: '',
      amountMinor: amount,
      receiveMinor: amount,
      // The balance as it was with this money still in it, then without it (now).
      beforeMinor: (derived?.available ?? BigInt(0)) + amount,
      bank: bankLabel(released.bank) ?? 'Your bank',
      open: true,
      shown: 'checking',
      settled: false,
      held: true,
    });
    // Only a new list read decides it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);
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
  // The sheet belongs to the amount phase: a live re-read that leaves it closes the sheet, so
  // coming back never re-opens it unasked (review M5).
  if (confirming && phase !== 'amount') setConfirming(false);

  return (
    <div className="dp dpw">
      <section className="dpw-hd" aria-labelledby="dpw-hi">
        <Chip>{withdrawChip(derived?.firstNote ?? null)}</Chip>
        <h1 id="dpw-hi" className="dp-hi" tabIndex={-1}>
          Withdraw to your bank.
        </h1>
      </section>
      {!online && (
        // SCREENS §16 offline, as Home's: the last data stays, the money actions wait.
        <Banner
          icon="info"
          title="You’re offline. Showing what we last had."
          testId="offline"
        />
      )}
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
          <WithdrawOutcome
            model={model}
            ended={real !== null && NOT_ARRIVING.includes(real)}
          />
          {/* Home's same total, its ready line and its parts, in every state, with or without a
              bank (flow fixes #9). */}
          {model.money && (
            <PosterMoneyTotal id={`${model.id}-total`} money={model.money} />
          )}
          {phase === 'amount' ? (
            <AmountPanel
              model={model}
              pilotNotice={pilotNotice}
              online={online}
              holder={holder}
              onContinue={() => {
                const ready = derived?.ready;
                confirmed.current = {
                  before: derived?.available ?? BigInt(0),
                  bank: (ready && bankLabel(ready.destination)) ?? 'Your bank',
                };
                setConfirming(true);
              }}
              fieldRef={field}
            />
          ) : (
            <StatePanel
              model={model}
              phase={phase}
              pilotNotice={pilotNotice}
              online={online}
            />
          )}
          <WithdrawLower model={model} />
          <ConfirmSheet
            open={confirming && phase === 'amount'}
            onClose={() => setConfirming(false)}
            model={model}
            online={online}
            holder={holder}
            onSent={(r) => {
              // Reaching an ending after a close means it was already told.
              told.current = null;
              setAct({
                payoutId: r.payoutId,
                status: r.status,
                amountMinor: r.amountMinor,
                receiveMinor: r.receiveMinor,
                beforeMinor: confirmed.current.before,
                bank: confirmed.current.bank,
                open: true,
                shown: 'leaving',
                settled: false,
              });
            }}
            onBlocked={() => field.current?.focus()}
          />
        </>
      )}
      {act?.open && (
        <MoneyAct
          key={act.payoutId}
          beat={act.shown}
          amountMinor={act.amountMinor}
          receiveMinor={settledMinor}
          beforeMinor={act.beforeMinor}
          bank={act.bank}
          lite={lite}
          receiptEmailed={receiptEmailed}
          held={act.held ?? false}
          returnFocus={() => {
            // Try again: the amount field. Otherwise the trigger (the hold bar) closed with the
            // sheet: Continue, else the heading.
            if (retrying.current) {
              retrying.current = false;
              field.current?.focus();
              return;
            }
            const to =
              document.querySelector<HTMLElement>('.dpw .dpw-continue') ??
              document.getElementById('dpw-hi');
            to?.focus();
          }}
          onClose={() => {
            // Closed at an ending: nothing more to tell.
            if (FINAL.includes(act.shown)) told.current = act.payoutId;
            setAct({ ...act, open: false });
          }}
          onRetry={() => {
            told.current = act.payoutId;
            retrying.current = true;
            setAct({ ...act, open: false });
          }}
        />
      )}
      {toast && (
        <PosterToast hideAmounts text={toast} onDone={() => setToast(null)} />
      )}
      <canvas ref={canvas} className="dpw-burst" aria-hidden="true" />
    </div>
  );
}
