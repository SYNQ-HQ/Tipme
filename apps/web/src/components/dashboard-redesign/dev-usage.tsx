'use client';
import Link from 'next/link';
import { useCallback } from 'react';
import type { DeveloperPlan, DeveloperUsage } from '@tipme/contracts';
import { developerApi } from '@/lib/developers/developer-api';
import { planName } from '@/lib/developers/developer-words';
import {
  limitRows,
  liveMeters,
  testMeters,
  type Meter,
} from '@/lib/redesign-developers';
import { Failed, useRead, Wait } from './dev-parts';
import { RedesignDevelopers, type Dev } from './developers';
import { useWide } from './use-wide';

export const DevUsage = () => (
  <RedesignDevelopers tab="usage">
    {(dev) => <Usage key={dev.mode} dev={dev} />}
  </RedesignDevelopers>
);

const PLANS: DeveloperPlan[] = ['free', 'pro', 'business_pro'];
const count = (n: number) => n.toLocaleString('en-NG');

function Usage({ dev: { mode } }: { dev: Dev }) {
  const { value, reload } = useRead(
    useCallback(() => developerApi.usage(mode), [mode]),
  );
  if (value.kind === 'loading') return <Wait words="Loading your usage" />;
  if (value.kind === 'failed')
    return <Failed what="Your usage" onRetry={reload} />;
  const usage = value.data;
  const live = mode === 'live';
  return (
    <>
      <section className="dr-card">
        <h2>{live ? `Now, on ${planName(usage.plan)}` : 'Now, in Test'}</h2>
        <p className="dr-quiet">
          {live
            ? `${count(usage.monthCalls)} calls this month.`
            : 'Test has its own limits, the same on every plan.'}
        </p>
        <div className="dr-bizuse dr-usage">
          {(live ? liveMeters(usage) : testMeters(usage)).map((meter) => (
            <Bar key={meter.label} of={meter} />
          ))}
        </div>
        {live && usage.plan === 'free' && (
          <div className="dr-acts">
            <Link
              className="dr-btn dr-btn--white dr-btn--small"
              href="/dashboard/pro"
            >
              See Pro
            </Link>
          </div>
        )}
      </section>
      <Limits usage={usage} />
    </>
  );
}

function Bar({ of: { label, used, cap, tone, note } }: { of: Meter }) {
  const part =
    used === null || cap <= 0
      ? 0
      : Math.min(100, Math.round((used / cap) * 100));
  return (
    <div data-tone={tone || undefined}>
      <p>
        <span>{label}</span>
        <b>
          {used === null ? 'Not known' : count(used)}{' '}
          <small>of {count(cap)}</small>
        </b>
      </p>
      {used !== null && (
        <i role="img" aria-label={`${part}% used`}>
          <i style={{ width: `${used > 0 ? Math.max(part, 1.5) : 0}%` }} />
        </i>
      )}
      {note && <small>{note}</small>}
    </div>
  );
}

function Limits({ usage }: { usage: DeveloperUsage }) {
  const wide = useWide();
  return (
    <details className="dr-card dr-why" open={wide || undefined}>
      <summary>What each plan allows</summary>
      <table className="dr-limits">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Limit</span>
            </th>
            {PLANS.map((plan) => (
              <th key={plan} scope="col">
                {planName(plan)}
                {plan === usage.plan && (
                  <span className="sr-only"> (yours)</span>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {limitRows.map(([name, label]) => (
            <tr key={name}>
              <th scope="row">{label}</th>
              {PLANS.map((plan) => (
                <td
                  key={plan}
                  data-label={planName(plan)}
                  data-mine={plan === usage.plan || undefined}
                >
                  {count(usage.plans[plan][name])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        In Test, every plan gets {count(usage.testRequestsPerMinute)} calls a
        minute and {count(usage.testWebhookEndpoints)} webhooks.
      </p>
    </details>
  );
}
