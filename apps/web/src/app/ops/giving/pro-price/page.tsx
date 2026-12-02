'use client';
import { useCallback, useEffect, useId, useState } from 'react';
import type { OpsProPrice } from '@tipme/contracts';
import { Card, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Money } from '@/components/money';
import { PriceCard, who } from '@/components/ops/pro-price-card';
import { when } from '@/lib/ops-client';
import { opsFetch } from '@/lib/ops-staff-api';

const WORDS = {
  title: 'Giving Pro',
  path: '/v1/ops/giving-pro-price',
  testId: 'giving-pro-price',
  shownOn: 'Giving → Plan',
} as const;

/**
 * Giving Pro's price (TipMe Giving, Task 13, spec §7): what one month costs an organisation. There
 * is no default (O3): until someone sets it, Giving Pro isn't on sale. A change applies to new
 * months only; another qualified person approves it, or a lone admin saves it alone with an alert.
 * The route is 404 while the `giving` switch is off, and so is this page's answer.
 */
export default function GivingProPricePage() {
  const id = useId();
  const [state, setState] = useState<OpsProPrice | null | undefined>(undefined);

  const load = useCallback(async () => {
    const answer = await opsFetch<OpsProPrice>(WORDS.path);
    setState(answer.ok ? answer.data : null);
  }, []);

  useEffect(() => {
    void opsFetch<OpsProPrice>(WORDS.path).then((answer) =>
      setState(answer.ok ? answer.data : null),
    );
  }, []);

  if (state === null)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Giving Pro price</h1>
        <LoadFailed dense title="Couldn’t load the price" onRetry={load}>
          Your role may not include it, Giving may be off, or the connection
          failed.
        </LoadFailed>
      </section>
    );
  if (state === undefined)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Giving Pro price</h1>
        <Skeleton label="Loading the price" />
      </section>
    );

  return (
    <section className="dashboard-section ops-page-body">
      <h1>Giving Pro price</h1>
      <p className="tm-hint">
        What one month of Giving Pro costs an organisation, shown in Giving →
        Plan. A change applies to new months only.
      </p>
      {!state.current && (
        <Slip dense tone="neutral" title="Not on sale yet">
          No price has been set, so organisations can’t buy Giving Pro. Set one
          below to put it on sale.
        </Slip>
      )}
      <div className="ops-prices">
        <PriceCard words={WORDS} state={state} onChanged={load} />
      </div>
      <Card className="settings-section">
        <h2 id={`${id}-history`}>History</h2>
        {state.history.length === 0 ? (
          <EmptyWell title="No price yet" headingLevel={3}>
            <p>Prices appear here once set.</p>
          </EmptyWell>
        ) : (
          <ol aria-labelledby={`${id}-history`} className="ops-list">
            {state.history.map((row) => (
              <li key={row.id}>
                <strong>
                  <Money minor={BigInt(row.amountMinor)} /> a month
                </strong>{' '}
                · {when(row.effectiveFrom)} · {who(row)}
                <br />
                <span className="tm-hint">{row.reason}</span>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </section>
  );
}
