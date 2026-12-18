'use client';
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import type {
  DeveloperLimitName,
  DeveloperPlan,
  DeveloperUsage,
} from '@tipme/contracts';
import { developerApi } from '@/lib/developers/developer-api';
import { countOf, meterTone, planName } from '@/lib/developers/developer-words';
import { DevelopersFrame, type DevContext } from './developers-frame';
import {
  Card,
  Failed,
  Head,
  LiveClosed,
  LoadingCard,
  Pill,
  Slip,
  Stamp,
  Word,
} from './parts';

// D5 Usage and limits (board D5, approved 18 Dec 2026): L1, opens loud with today's server calls as
// a giant count. Numbers come from the usage read (stored limits win over the code's defaults).

export function UsageScreen() {
  return (
    <DevelopersFrame tab="d5" testId="developers-usage">
      {(ctx) => <Usage ctx={ctx} />}
    </DevelopersFrame>
  );
}

const PRO = '/dashboard/pro';
const PLANS: DeveloperPlan[] = ['free', 'pro', 'business_pro'];
// Board LIMN, in its order. Two rows say what step 6a built: checkouts an hour count the whole
// account (not per key), and failed payments pause every live key of the account (6a fix m1).
const ROWS: [DeveloperLimitName, string][] = [
  ['requests_per_minute', 'Calls a minute'],
  ['requests_per_day', 'Calls a day (live)'],
  ['checkouts_per_hour', 'Live checkouts an hour'],
  ['open_checkouts', 'Unpaid checkouts open at once, per key'],
  [
    'failed_payments_per_hour',
    'Failed payments an hour before live keys pause for 24 hours',
  ],
  ['live_secret_keys', 'Live secret keys'],
  ['webhook_endpoints', 'Live webhook endpoints'],
];
const n = (v: number) => v.toLocaleString('en-NG');

type Read =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ok'; usage: DeveloperUsage };

function Usage({ ctx }: { ctx: DevContext }) {
  const { mode, setMode, open, sub } = ctx;
  const [read, setRead] = useState<Read>({ kind: 'loading' });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!open) return;
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the loading state shows while the read runs
    setRead({ kind: 'loading' });
    void developerApi.usage(mode).then((r) => {
      if (live)
        setRead(r.ok ? { kind: 'ok', usage: r.data } : { kind: 'failed' });
    });
    return () => {
      live = false;
    };
  }, [mode, open, round]);

  const plain = <Head pre={sub} chip="Developers" hi="Usage and limits" />;
  if (!open)
    return (
      <>
        {plain}
        <LiveClosed what="Live keys" onTest={() => setMode('test')} />
      </>
    );
  if (read.kind === 'loading')
    return (
      <>
        {plain}
        <LoadingCard label="Loading your usage" />
      </>
    );
  if (read.kind === 'failed')
    return (
      <>
        {plain}
        <Failed
          title="Your usage didn’t load."
          onRetry={() => setRound((r) => r + 1)}
        />
      </>
    );
  const u = read.usage;
  return mode === 'test' ? (
    <TestUsage u={u} sub={sub} />
  ) : (
    <LiveUsage u={u} sub={sub} />
  );
}

function Meter({
  label,
  used,
  cap,
  note,
}: {
  label: string;
  used: number | null;
  cap?: number;
  note?: string;
}) {
  const pc =
    cap && used !== null ? Math.min(100, Math.round((used / cap) * 100)) : 0;
  const tone = cap && used !== null ? meterTone(used, cap) : '';
  return (
    <div className={`dpd-m${tone ? ` ${tone}` : ''}`}>
      <div>
        <span>{label}</span>
        <span>
          {countOf(used)}
          {cap ? ` of ${n(cap)}` : ''}
        </span>
      </div>
      {cap && used !== null ? (
        <span className="dpd-tr" role="img" aria-label={`${pc}% used`}>
          <i style={{ width: `${pc}%` }} />
        </span>
      ) : null}
      {note && <small>{note}</small>}
    </div>
  );
}

function LimitsTable({ u }: { u: DeveloperUsage }) {
  const cls = (p: DeveloperPlan) => (p === u.plan ? 'me' : 'op');
  return (
    <>
      <h2 className="dpd-sech dp-rv">
        Limits by <em>plan</em>.
      </h2>
      <Card label="Limits by plan">
        <table className="dpd-lim">
          <thead>
            <tr>
              <th>Limit</th>
              {PLANS.map((p) => (
                <th key={p} className={cls(p)}>
                  {planName(p)}
                  {p === u.plan && <span className="dpd-sr"> (your plan)</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map(([name, label]) => (
              <tr key={name}>
                <td>{label}</td>
                {PLANS.map((p) => (
                  <td key={p} className={cls(p)}>
                    {n(u.plans[p][name])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ marginTop: 12 }}>
          <p className="dpd-hint">
            Test mode: {n(u.testRequestsPerMinute)} calls a minute and{' '}
            {n(u.testWebhookEndpoints)} test endpoints on every plan. TipMe can
            change these numbers; this table always shows today’s.
          </p>
        </div>
      </Card>
    </>
  );
}

function PlanCard({ u }: { u: DeveloperUsage }) {
  const pro = u.plans.pro;
  if (u.plan === 'free')
    return (
      <Card title="More room on Pro">
        <p className="dpd-p">
          {n(pro.requests_per_day)} server calls a day,{' '}
          {n(pro.checkouts_per_hour)} live checkouts an hour,{' '}
          {n(pro.live_secret_keys)} live secret keys and{' '}
          {n(pro.webhook_endpoints)} live endpoints.
        </p>
        <div className="dpd-btns" style={{ marginTop: 14 }}>
          <Pill tone="p" sm href={PRO}>
            See Pro
          </Pill>
        </div>
      </Card>
    );
  return (
    <Card title="Your plan">
      <p className="dpd-p">
        Pro limits apply to every key you hold. Business Pro limits apply when
        you own a verified business on Business Pro.
      </p>
    </Card>
  );
}

function LiveUsage({ u, sub }: { u: DeveloperUsage; sub: ReactNode }) {
  const L = u.plans[u.plan];
  const cap = L.requests_per_day;
  const used = u.today ? u.today.secret : null;
  const s = countOf(used);
  const tone = used === null ? '' : meterTone(used, cap);
  const pct = used === null ? 0 : Math.round((used / cap) * 100);
  const seePro =
    u.plan === 'free' ? (
      <Pill tone="k" sm href={PRO}>
        See Pro
      </Pill>
    ) : undefined;
  return (
    <>
      <Head
        pre={sub}
        chip="Developers"
        hi="Usage and limits"
        big={
          <div
            className="dpd-count dp-rl"
            style={{ '--n': s.length } as CSSProperties}
            role="img"
            aria-label={`${s} server calls today`}
          >
            {s}
          </div>
        }
        say={
          <>
            of <em>{n(cap)}</em> server calls today. The count starts again at
            1:00 am.
          </>
        }
        stamps={
          <>
            <Stamp label="Your plan" value={planName(u.plan)} />
            <Stamp
              label="This month"
              value={n(u.monthCalls)}
              small="calls in your request log"
              white
            />
          </>
        }
      />
      {tone === 'warn' && (
        <>
          <Slip
            tone="waiting"
            title={`You’ve used ${pct}% of today’s server calls.`}
            actions={seePro}
          >
            At {n(cap)} your secret keys get 429 (RATE_LIMITED) until 1:00 am.
            Browser calls have their own count.
          </Slip>
          <div className="dpd-gap" />
        </>
      )}
      {tone === 'bad' && (
        <>
          <Slip
            tone="error"
            title={`Today’s ${n(cap)} server calls are used up.`}
            actions={seePro}
          >
            Calls with your secret keys get 429 (RATE_LIMITED) until 1:00 am
            Lagos time (midnight UTC). Calls with publishable keys have their
            own count and still work.
          </Slip>
          <div className="dpd-gap" />
        </>
      )}
      <div className="dpd-grid">
        <div className="dpd-g7">
          <Card title="Today, live">
            <div className="dpd-meters">
              <Meter
                label="Server calls today (secret keys)"
                used={used}
                cap={cap}
              />
              <Meter
                label="Browser calls today (publishable keys)"
                used={u.today ? u.today.publishable : null}
                cap={cap}
                note="Counted on their own, so a copied publishable key can’t use up your server’s calls."
              />
              <Meter
                label="Calls this minute (secret keys)"
                used={u.thisMinute ? u.thisMinute.secret : null}
                cap={L.requests_per_minute}
              />
              <Meter
                label="Live checkouts this hour"
                used={u.checkoutsThisHour}
                cap={L.checkouts_per_hour}
                note="More get 429 until the hour since the oldest one passes."
              />
              <Meter
                label="Live secret keys"
                used={u.liveSecretKeys}
                cap={L.live_secret_keys}
              />
              <Meter
                label="Live webhook endpoints"
                used={u.webhookEndpoints}
                cap={L.webhook_endpoints}
              />
            </div>
          </Card>
        </div>
        <div className="dpd-g5">
          <PlanCard u={u} />
        </div>
      </div>
      <LimitsTable u={u} />
    </>
  );
}

function TestUsage({ u, sub }: { u: DeveloperUsage; sub: ReactNode }) {
  const perMinute = n(u.testRequestsPerMinute);
  // The busier kind of key this minute: each kind counts on its own.
  const minute = u.thisMinute
    ? Math.max(u.thisMinute.secret, u.thisMinute.publishable)
    : null;
  return (
    <>
      <Head
        pre={sub}
        chip="Developers"
        hi="Usage and limits"
        big={<Word>{perMinute}</Word>}
        say={
          <>
            calls a minute in test mode, <em>on every plan</em>. No daily limit.
          </>
        }
        stamps={
          <Stamp
            label="Test endpoints"
            value={`${n(u.webhookEndpoints)} of ${n(u.testWebhookEndpoints)}`}
          />
        }
      />
      <div className="dpd-grid">
        <div className="dpd-g7">
          <Card title="Test mode now">
            <div className="dpd-meters">
              <Meter
                label="Calls this minute"
                used={minute}
                cap={u.testRequestsPerMinute}
                note="Each mode and kind of key counts on its own."
              />
              <Meter
                label="Test endpoints"
                used={u.webhookEndpoints}
                cap={u.testWebhookEndpoints}
              />
            </div>
          </Card>
        </div>
        <div className="dpd-g5">
          <PlanCard u={u} />
        </div>
      </div>
      <LimitsTable u={u} />
    </>
  );
}
