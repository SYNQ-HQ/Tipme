'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type {
  OpsApproval,
  OpsHealth,
  OpsMetricsEnvelope,
  OpsStaffActivity,
  OpsWithdrawalsSwitch,
  WebVitalSummary,
} from '@tipme/contracts';
import { PosterSheet } from '@/app/dashboard/poster-more';
import { useHold } from '@/app/dashboard/use-hold';
import { Banner, Chip, Pill, Stamp, Tape } from '@/components/dashboard-poster';
import { shake, sparks } from '@/components/dashboard-poster/effects';
import { PosterStage } from '@/components/dashboard-poster/poster-stage';
import { playSound } from '@/components/dashboard-poster/sound-toggle';
import type { TapeItem } from '@/components/dashboard-poster/tape';
import { ReasonAction } from '@/components/ops/reason-action';
import { useWithdrawalsSwitch } from '@/components/ops/withdrawals-switch';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { formatNaira } from '@/lib/demo-amount';
import { liveSwitchView } from '@/lib/live-switch-view';
import { change } from '@/lib/money';
import { STAFF_ACTIVITY_WORDS } from '@/lib/ops-answers';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import {
  funnelHeight,
  funnelShare,
  overviewHead,
  slamMotion,
  vitalMeter,
  withdrawalsPauses,
  withdrawalsWhy,
  type WithdrawalsWord,
} from '@/lib/ops-poster';
import { actionWords, opsFetch } from '@/lib/ops-staff-api';
import { reserveView } from '@/lib/payment-reserve';

// The admin Overview in the poster style (plan 2026-12-14-ops-poster-shell; reference/admin.html
// SCREENS.ops). Presentation only: it reads what today's Overview reads (app/ops/page.tsx and its
// WithdrawalsSwitch, WaitingRequests and StaffActivity), with the same permissions, and the giant
// word changes the switch through today's call, Why box and fresh-code prompt.

const HOLD_MS = 1400;

const percent = (rate: number | null) =>
  rate === null ? '—' : `${Math.round(rate * 1000) / 10}%`;
const duration = (seconds: number | null) =>
  seconds === null
    ? '—'
    : seconds < 120
      ? `${seconds} s`
      : `${Math.round(seconds / 60)} min`;
const vitalNames: Record<WebVitalSummary['metric'], string> = {
  LCP: 'Largest paint (LCP)',
  INP: 'Response to taps (INP)',
  CLS: 'Layout shift (CLS)',
  FCP: 'First paint (FCP)',
  TTFB: 'Server response (TTFB)',
};
const vitalValue = (metric: WebVitalSummary['metric'], value: number | null) =>
  value === null
    ? '—'
    : metric === 'CLS'
      ? value.toFixed(3)
      : value >= 1000
        ? `${(value / 1000).toFixed(2)} s`
        : `${value} ms`;

/** A read of one admin route, as today's Overview pieces read it: null while loading. */
function useOpsRead<T>(path: string, enabled: boolean) {
  const [data, setData] = useState<T | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let current = true;
    void opsFetch<T>(path).then((result) => {
      if (!current) return;
      setFailed(!result.ok);
      if (result.ok) setData(result.data);
    });
    return () => {
      current = false;
    };
  }, [path, enabled]);
  return { data, failed };
}

/** The sentence under the giant thing, with its one highlighted part. */
function Say({ text, highlight }: { text: string; highlight: string }) {
  const at = highlight ? text.indexOf(highlight) : -1;
  if (at === -1) return <p className="dp-say dp-rl">{text}</p>;
  return (
    <p className="dp-say dp-rl">
      {text.slice(0, at)}
      <em>{highlight}</em>
      {text.slice(at + highlight.length)}
    </p>
  );
}

function Card({
  title,
  right,
  children,
}: {
  title: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="ops-card dp-rv" aria-label={title}>
      <div className="ops-cardhead">
        <h3>{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function Table({
  label,
  head,
  rows,
}: {
  label: string;
  head: string[];
  rows: { key: string; cells: ReactNode[] }[];
}) {
  return (
    <div className="ops-ot">
      <table aria-label={label}>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell, i) => (
                <td key={i}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The slammed stamp (MOTION; reference oslam): the word lands, the poster shakes, sparks fly and
 * the thud plays (sound on only). Reduced motion: the stamp shows still, nothing shakes or flies.
 */
function useSlam(root: React.RefObject<HTMLDivElement | null>) {
  const [slam, setSlam] = useState<{ text: string; n: number } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const fire = (text: string) => {
    setSlam((was) => ({ text, n: (was?.n ?? 0) + 1 }));
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSlam(null), 1200);
    playSound('thud');
    const motion = slamMotion({
      reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
      lite: readDashboardLite(window),
    });
    if (motion.shake && root.current) shake(root.current);
    if (motion.sparks) sparks(window.innerWidth / 2, window.innerHeight * 0.42);
  };
  const stamp = slam && (
    <div key={slam.n} className="ops-slam" aria-hidden="true">
      {slam.text}
    </div>
  );
  return { fire, stamp };
}

/** The giant word, held 1.4 s (or Enter) to open the confirm sheet with today's Why box. */
function HeldWord({
  word,
  label,
  onDone,
}: {
  word: string;
  label: string;
  onDone: () => void;
}) {
  const { attach, holding, handlers } = useHold(onDone, true, HOLD_MS);
  return (
    <div
      ref={attach}
      className={`ops-word ops-hold dp-rl${holding ? ' ops-on' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={label}
      data-testid="withdrawals-word"
      {...handlers}
    >
      {word}
    </div>
  );
}

function wordOf(
  state: OpsWithdrawalsSwitch | 'unknown' | null | undefined,
): WithdrawalsWord | null {
  if (state === null || state === undefined) return null;
  if (state === 'unknown') return 'unknown';
  return state.paused ? 'off' : 'on';
}

export function PosterOverview() {
  const access = useOpsAccess();
  const mayStop = can(access, 'payouts.resolve');
  const mayRead = can(access, 'analytics.view');
  const mayAudit = can(access, 'audit.view');
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const pending = useOpsRead<OpsApproval[]>(
    '/v1/ops/approvals?status=pending',
    true,
  );
  const activity = useOpsRead<OpsStaffActivity[]>(
    '/v1/ops/staff-activity',
    mayAudit,
  );
  const health = useOpsRead<OpsMetricsEnvelope<OpsHealth>>(
    '/v1/ops/metrics/health',
    mayRead,
  );
  const [openedAt] = useState(() => Date.now());
  const metrics = health.data?.metrics ?? null;
  const waiting = pending.data ? pending.data.length : null;

  // The tape (reference ltape): staff activity and the open issues, from the reads above. It is
  // hidden from screen readers; the same facts are in the tables and Reliability below.
  const tape: TapeItem[] = [
    ...(activity.data ?? []).slice(0, 8).map((row) => ({
      id: `a${row.seq}`,
      content: (
        <>
          <b>{STAFF_ACTIVITY_WORDS[row.action] ?? row.action}</b>
          {row.seriousAction ? ` ${actionWords(row.seriousAction)}` : ''} ·{' '}
          {row.staffHint ?? 'The system'}
        </>
      ),
    })),
    ...(metrics
      ? [
          {
            id: 'issues',
            content: (
              <>
                <b>Open issues</b> {metrics.reliability.openIssues.money} money
                · {metrics.reliability.openIssues.account} account ·{' '}
                {metrics.reliability.openIssues.info} info
              </>
            ),
          },
        ]
      : []),
  ];

  return (
    <div ref={root} className="dp ops-ov">
      <h1 className="dp-sr">Overview</h1>
      {mayStop ? (
        <SwitchHead waiting={waiting} health={metrics} onSlam={fire} />
      ) : (
        <ReadOnlyHead
          waiting={waiting}
          word={wordOf(metrics?.withdrawalsSwitch)}
          health={metrics}
        />
      )}
      {stamp}
      {metrics && <Warnings health={health.data!} openedAt={openedAt} />}
      {health.failed && (
        <div className="ops-banners">
          <Banner
            icon="info"
            title="Couldn’t load the numbers"
            action={{ label: 'Go to the issues inbox', href: '/ops/issues' }}
          >
            The connection failed, or your access changed.
          </Banner>
        </div>
      )}
      <Tape items={tape} tone="black" angle={-2.2} />
      <Approvals rows={pending.data} failed={pending.failed} />
      {mayRead && !metrics && !health.failed && (
        <p className="ops-mute" role="status">
          Loading the overview
        </p>
      )}
      {metrics && <Numbers health={metrics} />}
      {mayAudit && <StaffTable rows={activity.data} failed={activity.failed} />}
    </div>
  );
}

/** The head's shared parts: the stage, the chip and the voice line. */
function HeadTop({ hi }: { hi: string }) {
  return (
    <>
      <div className="ops-stage">
        <PosterStage />
      </div>
      <div className="dp-rl">
        <Chip>Overview · this week against last</Chip>
      </div>
      <p className="dp-hi dp-rl">{hi}</p>
    </>
  );
}

function HeadActions({
  waiting,
  health,
}: {
  waiting: number | null;
  health: OpsHealth | null;
}) {
  const open = health
    ? health.reliability.openIssues.money +
      health.reliability.openIssues.account +
      health.reliability.openIssues.info
    : null;
  return (
    <div className="ops-acts dp-rl">
      <Pill tone="purple" href="/ops/approvals">
        {waiting === null ? 'Approvals' : `Approvals (${waiting})`}
      </Pill>
      <Pill tone="outline" href="/ops/issues">
        {open === null ? 'Issues inbox' : `Issues inbox (${open})`}
      </Pill>
    </div>
  );
}

/** Money this week (reference lstamps): the small numbers, as stamps. */
function MoneyStamps({
  health,
  openedAt,
}: {
  health: OpsHealth;
  openedAt: number;
}) {
  const reserve = reserveView(health.reserve ?? null, openedAt);
  return (
    <div className="dp-stamps dp-rv">
      <Stamp
        label="Tips paid"
        value={String(health.money.tipCount.thisWeek)}
        change={{
          text: `${health.money.tipCount.lastWeek} last week`,
          tone: '',
        }}
      />
      <Stamp
        label="Amount tipped"
        value={formatNaira(health.money.grossMinor.thisWeek)}
        change={{
          text: `${formatNaira(health.money.grossMinor.lastWeek)} last week`,
          tone: '',
        }}
      />
      <Stamp
        label="TipMe keeps"
        value={formatNaira(health.money.platformFeeMinor.thisWeek)}
        change={{ text: 'after processing', tone: '' }}
      />
      <Stamp
        label="Reserve"
        value={reserve.value}
        change={{ text: reserve.hint, tone: '' }}
      />
    </div>
  );
}

/** Someone who may stop withdrawals: the giant word is held to switch them. */
function SwitchHead({
  waiting,
  health,
  onSlam,
}: {
  waiting: number | null;
  health: OpsHealth | null;
  onSlam: (text: string) => void;
}) {
  const { state, change: changeSwitch } = useWithdrawalsSwitch();
  const [openedAt] = useState(() => Date.now());
  const [asking, setAsking] = useState(false);
  const [sending, setSending] = useState(false);
  const [said, setSaid] = useState('');
  const confirmBox = useRef<HTMLDivElement>(null);
  const word = wordOf(state);
  // What holding sends: off only when read as off; on or unread, it stops them (today's safe-off).
  const pause = word ? withdrawalsPauses(word) : true;
  const paused = !pause;
  const head = word ? overviewHead(word, waiting) : null;
  const why = withdrawalsWhy(paused);
  // The sheet opens after this renders: put the cursor in the Why box once it is shown.
  useEffect(() => {
    if (asking) confirmBox.current?.querySelector('textarea')?.focus();
  }, [asking]);
  return (
    <section
      className="ops-head"
      aria-label="Withdrawals"
      data-testid="withdrawals-switch"
    >
      <HeadTop hi="Withdrawals are" />
      {head ? (
        <>
          <HeldWord
            word={head.word}
            label={head.label}
            onDone={() => setAsking(true)}
          />
          <Say text={head.say.text} highlight={head.say.highlight} />
          {state && state !== 'unknown' && state.paused && (
            // Today's detail, word for word: what stopping does and since when.
            <p className="ops-since dp-rl">
              New withdrawals are refused and queued ones wait, reserved.
              Withdrawals already with the provider can’t be recalled and still
              settle.
              {state.changedAt ? ` Since ${when(state.changedAt)}.` : ''}
            </p>
          )}
          <span className="ops-holdtip dp-rl">{head.holdTip}</span>
        </>
      ) : (
        <p className="ops-mute" role="status">
          Reading the withdrawals switch
        </p>
      )}
      <p role="status" className="dp-sr">
        {said}
      </p>
      <HeadActions waiting={waiting} health={health} />
      {health && <MoneyStamps health={health} openedAt={openedAt} />}
      <PosterSheet
        open={asking}
        onClose={() => setAsking(false)}
        title="Are you sure?"
        testId="withdrawals-confirm"
        busy={sending}
      >
        {asking && head && (
          <div className="ops-dps-page ops-confirm" ref={confirmBox}>
            <p>{head.label}</p>
            <ReasonAction
              startOpen
              open={
                paused
                  ? 'Switch withdrawals back on…'
                  : 'Switch off all withdrawals…'
              }
              field={why.field}
              submit={why.submit}
              errorTitle="Check what happened"
              onCancel={() => setAsking(false)}
              onSubmit={async (reason) => {
                setSending(true);
                const problem = await changeSwitch(pause, reason).finally(() =>
                  setSending(false),
                );
                if (!problem) {
                  setAsking(false);
                  setSaid(
                    paused
                      ? 'Withdrawals are switched on.'
                      : 'Withdrawals are switched off.',
                  );
                  onSlam(why.stamp);
                }
                return problem;
              }}
            />
          </div>
        )}
      </PosterSheet>
    </section>
  );
}

/**
 * Someone who may not stop withdrawals: the answer from the numbers' read when they may read it,
 * still and never held; else the head answers how many requests wait for a second person.
 */
function ReadOnlyHead({
  waiting,
  word,
  health,
}: {
  waiting: number | null;
  word: WithdrawalsWord | null;
  health: OpsHealth | null;
}) {
  const head = word ? overviewHead(word, waiting) : null;
  const [openedAt] = useState(() => Date.now());
  return (
    <section className="ops-head" aria-label="Overview">
      {head ? (
        <>
          <HeadTop hi="Withdrawals are" />
          <div className="ops-word dp-rl">{head.word}</div>
          <Say text={head.say.text} highlight={head.say.highlight} />
        </>
      ) : (
        <>
          <HeadTop hi="Waiting for a second person:" />
          <div className="ops-word dp-rl">
            {waiting === null ? '—' : waiting}
          </div>
        </>
      )}
      <HeadActions waiting={waiting} health={health} />
      {health && <MoneyStamps health={health} openedAt={openedAt} />}
    </section>
  );
}

/** Every notice today's Overview shows, as the reference's banners. */
function Warnings({
  health,
  openedAt,
}: {
  health: OpsMetricsEnvelope<OpsHealth>;
  openedAt: number;
}) {
  const m = health.metrics;
  const live = liveSwitchView(m.liveNow, m.liveSwitch ?? null);
  const reserve = reserveView(m.reserve ?? null, openedAt);
  const notices = [
    live.disagrees && (
      <Banner
        key="live"
        icon="info"
        title="The record of live payments disagrees"
      >
        This API’s setting and the last recorded change don’t match: a record
        that failed to write, or a deploy that failed partway. The first line
        under Reliability is what this API is doing now. Check the API log and
        the last deploy.
      </Banner>
    ),
    !health.collecting && (
      <Banner key="collect" icon="info" title="Anonymous collection is off">
        The funnel stays empty until the privacy decision (D-07) turns it on.
        Money, reliability and recipient numbers still come from TipMe’s own
        records.
      </Banner>
    ),
    reserve.status === 'low' && (
      <Banner key="low" icon="info" title="The payment reserve is low">
        Top it up so payout fees can be paid.
      </Banner>
    ),
    reserve.status === 'unreadable' && (
      <Banner
        key="unread"
        icon="info"
        title="The payment reserve can’t be read"
      >
        The last check could not read the balance. Check the payment partner and
        the worker.
      </Banner>
    ),
    reserve.stale && (
      <Banner
        key="stale"
        icon="clock"
        title="The payment reserve checks may have stopped"
      >
        The last reading is more than 45 minutes old, and the worker reads every
        15 minutes. Check the worker and the payment partner key.
      </Banner>
    ),
  ].filter(Boolean);
  if (notices.length === 0) return null;
  return <div className="ops-banners">{notices}</div>;
}

/** Requests waiting for a second person, as clipped paper notes (reference rcard.doc). */
function Approvals({
  rows,
  failed,
}: {
  rows: OpsApproval[] | null;
  failed: boolean;
}) {
  return (
    <section aria-labelledby="ops-ov-approvals">
      <h2 id="ops-ov-approvals" className="ops-sech ops-sech-first dp-rl">
        Waiting for a <em>second person.</em>
      </h2>
      {failed && (
        <p className="ops-mute">
          Couldn’t read what’s waiting. There may be requests waiting.{' '}
          <Link href="/ops/approvals">Open approvals</Link>
        </p>
      )}
      {!rows && !failed && (
        <p className="ops-mute" role="status">
          Loading pending approvals
        </p>
      )}
      {rows?.length === 0 && (
        <p className="ops-mute">Nothing is waiting for a second person.</p>
      )}
      {rows && rows.length > 0 && (
        <>
          <ul className="ops-notes">
            {rows.slice(0, 5).map((row) => (
              <li key={row.id} className="dp-paper ops-note">
                <small>
                  {row.requestedByHint ?? 'Staff'} · {when(row.createdAt)}
                </small>
                <h3>{actionWords(row.action)}</h3>
                <b>{row.summary}</b>
                <p>
                  {row.mine
                    ? 'You asked for this'
                    : row.canDecide
                      ? 'You can decide this'
                      : `Asked by ${row.requestedByHint ?? 'staff'}`}
                </p>
              </li>
            ))}
          </ul>
          <p className="ops-notes-foot">
            {rows.length > 5 && <>And {rows.length - 5} more. </>}
            <Link href="/ops/approvals">Open approvals</Link>
          </p>
        </>
      )}
    </section>
  );
}

/** The numbers, for those who may read them, in the reference's layout. */
function Numbers({ health }: { health: OpsHealth }) {
  const { money, reliability, recipients, funnel } = health;
  const webVitals = health.webVitals ?? [];
  const live = liveSwitchView(health.liveNow, health.liveSwitch ?? null);
  const steps = [
    { label: 'Visits', value: funnel.visits },
    { label: 'Amount chosen', value: funnel.amountSelected },
    { label: 'Payment started', value: funnel.paymentStarted },
    { label: 'Paid', value: funnel.tipsCompleted },
  ];
  const open =
    reliability.openIssues.money +
    reliability.openIssues.account +
    reliability.openIssues.info;
  const moneyRow = (
    key: string,
    label: string,
    pair: { thisWeek: string; lastWeek: string },
    amount: boolean,
  ) => ({
    key,
    cells: [
      label,
      amount ? (
        <span className="dp-amt">{formatNaira(pair.thisWeek)}</span>
      ) : (
        pair.thisWeek
      ),
      amount ? (
        <span className="dp-amt">{formatNaira(pair.lastWeek)}</span>
      ) : (
        pair.lastWeek
      ),
      change(pair.thisWeek, pair.lastWeek).text,
    ],
  });
  const count = (n: { thisWeek: number; lastWeek: number }) => ({
    thisWeek: String(n.thisWeek),
    lastWeek: String(n.lastWeek),
  });
  return (
    <>
      <h2 className="ops-sech dp-rl">
        From a visit to a <em>tip.</em>
      </h2>
      <div className="ops-grid">
        <div className="ops-c7">
          <Card
            title="Tipping funnel"
            right={<span className="ops-mute">this week</span>}
          >
            <ol className="ops-fun" aria-label="Tipping funnel this week">
              {steps.map((step, i) => (
                <li key={step.label}>
                  <b className="dp-num">{step.value}</b>
                  <i
                    aria-hidden="true"
                    style={{
                      height: `${funnelHeight(step.value, funnel.visits)}px`,
                      animationDelay: `${i * 0.1}s`,
                    }}
                  />
                  {step.label}
                  <span className="ops-mute">
                    {funnelShare(step.value, i ? steps[i - 1]!.value : null) ||
                      ' '}
                  </span>
                </li>
              ))}
            </ol>
          </Card>
        </div>
        <div className="ops-c5">
          <Card title="Reliability">
            <div className="ops-dps-row">
              <div className="ops-dps-txt">
                <b>Declined</b>
                <small>
                  {percent(reliability.declinedRate.lastWeek)} last week
                </small>
              </div>
              <b className="dp-num">
                {percent(reliability.declinedRate.thisWeek)}
              </b>
            </div>
            <div className="ops-dps-row">
              <div className="ops-dps-txt">
                <b>Median time to confirm</b>
                <small>
                  {duration(reliability.medianConfirmSeconds.lastWeek)} last
                  week
                </small>
              </div>
              <b className="dp-num">
                {duration(reliability.medianConfirmSeconds.thisWeek)}
              </b>
            </div>
            <div className="ops-dps-row">
              <div className="ops-dps-txt">
                <b>Stuck confirming now</b>
              </div>
              <span
                className={`ops-tag${reliability.stuckNow ? ' ops-warn' : ''}`}
              >
                {reliability.stuckNow}
              </span>
            </div>
            <div className="ops-dps-row">
              <div className="ops-dps-txt">
                <b>Open issues</b>
                <small>
                  {reliability.openIssues.money} money ·{' '}
                  {reliability.openIssues.account} account ·{' '}
                  {reliability.openIssues.info} info ·{' '}
                  <Link href="/ops/issues">Go to the issues inbox</Link>
                </small>
              </div>
              <b className="dp-num">{open}</b>
            </div>
            {live.current && (
              <div className="ops-dps-row">
                <div className="ops-dps-txt">
                  <b>Live payments</b>
                  <small data-testid="live-now">{live.current}</small>
                  {live.history && <small>{live.history}</small>}
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>
      <h2 className="ops-sech dp-rl">
        This week against <em>last.</em>
      </h2>
      <div className="ops-grid">
        <div className="ops-c12">
          <Card
            title="Money"
            right={
              <span className="ops-mute">
                From Monday, Lagos time
                {live.testMoney ? ' · test money only' : ''}
              </span>
            }
          >
            <Table
              label="Money this week against last week"
              head={['', 'This week', 'Last week', 'Change']}
              rows={[
                moneyRow('count', 'Tips paid', count(money.tipCount), false),
                moneyRow('gross', 'Amount tipped', money.grossMinor, true),
                moneyRow(
                  'fee',
                  'TipMe keeps (after processing)',
                  money.platformFeeMinor,
                  true,
                ),
                moneyRow('reward', 'Reward cost', money.rewardCostMinor, true),
              ]}
            />
          </Card>
        </div>
      </div>
      {webVitals.length > 0 && (
        <>
          <h2 className="ops-sech dp-rl">
            How fast it <em>feels.</em>
          </h2>
          <div className="ops-grid">
            {webVitals.map((vital) => {
              const meter = vitalMeter(vital.p75, vital.budget);
              return (
                <div key={vital.metric} className="ops-c4">
                  <section
                    className="ops-card ops-kpi dp-rv"
                    aria-label={vitalNames[vital.metric]}
                  >
                    <span className="ops-mute">{vitalNames[vital.metric]}</span>
                    <b className="dp-num">
                      {vitalValue(vital.metric, vital.p75)}
                    </b>
                    {meter && (
                      <div
                        className={`ops-meter${meter.over ? ' ops-over' : ''}`}
                        aria-hidden="true"
                      >
                        <i style={{ width: `${meter.width}%` }} />
                        <u />
                      </div>
                    )}
                    <span className="ops-mute">
                      {[
                        vital.budget === null
                          ? 'No budget'
                          : `Budget ${vitalValue(vital.metric, vital.budget)}`,
                        vital.withinBudget === null
                          ? null
                          : vital.withinBudget
                            ? 'within budget'
                            : 'over budget',
                        `${vital.samples} visits`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </section>
                </div>
              );
            })}
          </div>
          <p className="ops-mute ops-foot">
            75th percentile on phones over the last 28 days, against the launch
            budgets.
          </p>
        </>
      )}
      <h2 className="ops-sech dp-rl">
        Who is <em>joining.</em>
      </h2>
      <div className="dp-stamps dp-rv">
        <Stamp
          label="New sign-ups"
          value={String(recipients.newSignups.thisWeek)}
          change={{
            text: `${recipients.newSignups.lastWeek} last week`,
            tone: '',
          }}
        />
        <Stamp
          label="New pages"
          value={String(recipients.newPages.thisWeek)}
          change={{
            text: `${recipients.newPages.lastWeek} last week`,
            tone: '',
          }}
        />
        <Stamp label="Live pages now" value={String(recipients.livePages)} />
        <Stamp
          label="Recipients tipped"
          value={String(recipients.recipientsTipped.thisWeek)}
          change={{
            text: `${recipients.recipientsTipped.lastWeek} last week`,
            tone: '',
          }}
        />
        <Stamp
          label="Tipped both weeks"
          value={String(recipients.recipientsReturning)}
        />
      </div>
    </>
  );
}

/** Staff activity (today's StaffActivity) in the calm table card. */
function StaffTable({
  rows,
  failed,
}: {
  rows: OpsStaffActivity[] | null;
  failed: boolean;
}) {
  return (
    <>
      <h2 className="ops-sech dp-rl">
        What staff <em>did.</em>
      </h2>
      <Card title="Staff activity">
        {failed && (
          <p className="ops-mute">
            Couldn’t read staff activity. The audit log has the full record.
          </p>
        )}
        {!rows && !failed && (
          <p className="ops-mute" role="status">
            Loading staff activity
          </p>
        )}
        {rows?.length === 0 && (
          <p className="ops-mute">No staff changes recorded yet.</p>
        )}
        {rows && rows.length > 0 && (
          <Table
            label="Staff activity"
            head={['Action', 'Who', 'When']}
            rows={rows.map((row) => ({
              key: String(row.seq),
              cells: [
                <>
                  {STAFF_ACTIVITY_WORDS[row.action] ?? row.action}
                  {row.seriousAction
                    ? `: ${actionWords(row.seriousAction)}`
                    : ''}
                </>,
                row.staffHint ?? 'The system',
                when(row.at),
              ],
            }))}
          />
        )}
      </Card>
    </>
  );
}
