'use client';
import { useCallback, useEffect, useId, useState } from 'react';
import type { OpsProPrice } from '@tipme/contracts';
import { Card, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import { when } from '@/lib/ops-client';
import { opsFetch } from '@/lib/ops-staff-api';
import type { SessionResult } from '@/lib/session-client';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Money } from '@/components/money';
import { PLAN_WORD, PriceCard, who } from '@/components/ops/pro-price-card';
import { priceRowNotes } from '@/lib/ops-old-price';

/** Each price this screen sets: personal Pro always; Business Pro once its route answers. */
const PLANS = {
  personal: {
    title: 'Personal Pro',
    path: '/v1/ops/pro-price',
    testId: 'pro-price',
    shownOn: 'the Pro page',
  },
  business: {
    title: 'Business Pro',
    path: '/v1/ops/business-pro-price',
    testId: 'business-pro-price',
    shownOn: 'Business → Plan',
  },
} as const;
type Plan = keyof typeof PLANS;

/**
 * Both histories as one list, newest first, each row with its plan, the price it replaced (only when
 * the price moved) and the old price it shows or took away.
 */
function mergedHistory(states: OpsProPrice[]) {
  const rows = states.flatMap((state) => state.history);
  const newestFirst = [...rows].sort(
    (a, b) =>
      b.effectiveFrom.localeCompare(a.effectiveFrom) ||
      b.createdAt.localeCompare(a.createdAt),
  );
  return newestFirst.map((row) => {
    const before = newestFirst.find(
      (other) =>
        other.plan === row.plan &&
        other !== row &&
        (other.effectiveFrom < row.effectiveFrom ||
          (other.effectiveFrom === row.effectiveFrom &&
            other.createdAt < row.createdAt)),
    );
    return { row, notes: priceRowNotes(row, before ?? null) };
  });
}

/** Both prices at once; Business Pro's is 404 while the business_pro switch is off. */
const readBoth = () =>
  Promise.all([
    opsFetch<OpsProPrice>(PLANS.personal.path),
    opsFetch<OpsProPrice>(PLANS.business.path),
  ]);

/**
 * Prices (board BusinessPro section 4; board OpsProPrice; ADR-0015): what one month of Pro costs,
 * personal and, with the business_pro switch on, Business Pro. A change applies to new months only.
 * The Business Pro card shows only when its route answers (it is 404 with the flag off).
 */
export default function PricesPage() {
  const id = useId();
  const [states, setStates] = useState<Partial<Record<Plan, OpsProPrice>>>({});
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const apply = useCallback(
    ([personal, business]: SessionResult<OpsProPrice>[]) => {
      if (!personal?.ok) return setFailed(true);
      setStates({
        personal: personal.data,
        business: business?.ok ? business.data : undefined,
      });
      setLoaded(true);
    },
    [],
  );
  const load = useCallback(async () => apply(await readBoth()), [apply]);

  useEffect(() => {
    void readBoth().then(apply);
  }, [apply]);

  if (failed)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Prices</h1>
        <LoadFailed dense title="Couldn’t load the prices" onRetry={load}>
          Your role may not include them, or the connection failed.
        </LoadFailed>
      </section>
    );
  if (!loaded || !states.personal)
    return (
      <section className="dashboard-section ops-page-body">
        <h1>Prices</h1>
        <Skeleton label="Loading the prices" />
      </section>
    );

  const shownStates = [states.personal, states.business].filter(
    (state): state is OpsProPrice => state !== undefined,
  );
  const history = mergedHistory(shownStates);

  return (
    <section className="dashboard-section ops-page-body">
      <h1>Prices</h1>
      <p className="tm-hint">
        What one month costs, shown on the Pro page
        {states.business ? ' and in Business → Plan' : ''}. A change applies to
        new months only: months already paid or being paid aren’t changed.
      </p>

      <div className="ops-prices">
        <PriceCard
          words={PLANS.personal}
          state={states.personal}
          onChanged={load}
          withOld
        />
        {states.business && (
          <PriceCard
            words={PLANS.business}
            state={states.business}
            onChanged={load}
            withOld
          />
        )}
      </div>

      <Slip
        dense
        tone="neutral"
        title="New price applies to the next renewal; the shown price is honoured."
      >
        Someone mid-purchase pays what they saw, or is asked to confirm the new
        price. Another qualified person approves each change; a lone admin saves
        it alone, with an alert.
      </Slip>

      <Card className="settings-section">
        <h2 id={`${id}-history`}>History</h2>
        {history.length === 0 ? (
          <EmptyWell title="No changes yet" headingLevel={3}>
            <p>Prices appear here once set.</p>
          </EmptyWell>
        ) : (
          <ol aria-labelledby={`${id}-history`} className="ops-list">
            {history.map(({ row, notes }) => (
              <li key={row.id}>
                <strong>
                  <Money minor={BigInt(row.amountMinor)} /> a month
                </strong>{' '}
                · {PLAN_WORD[row.plan]} · {when(row.effectiveFrom)} · {who(row)}
                {notes.was !== null && (
                  <>
                    {' '}
                    · was <Money minor={notes.was} />
                  </>
                )}
                {notes.old?.kind === 'shows' && (
                  <>
                    {' '}
                    · shows <Money minor={notes.old.minor} /> struck through
                  </>
                )}
                {notes.old?.kind === 'removed' && <> · old price removed</>}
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
