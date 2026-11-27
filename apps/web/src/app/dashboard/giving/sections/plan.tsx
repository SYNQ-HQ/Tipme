'use client';
import { useCallback, useEffect, useState } from 'react';
import type { GivingPro } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, Skeleton, Slip, StateLine } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { Money } from '@/components/money';
import { givingPlanView } from '@/lib/giving/pro-plan';
import {
  loadGivingOrganisation,
  loadGivingPro,
  startGivingPro,
} from '@/lib/giving/setup-api';
import { dateOf } from '@/lib/lagos-time';
import type { SectionProps } from '../giving-shell';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.plan;

const REFUSALS: Record<string, string> = {
  PRO_PRICE_CHANGED: WORDS.priceChanged,
  PRO_CHECKOUT_UNAVAILABLE: WORDS.unavailable,
  PRO_ALREADY_RENEWED: WORDS.alreadyRenewed,
  NETWORK: COPY.offline,
};

/**
 * Giving Pro (Task 13, spec §7), for the owner only: the plan, the price staff set (none means it
 * isn't on sale, O3), the month and its grace, and buying a month on our payment partner's
 * checkout. A return from the checkout proves nothing: this reads the server again, and Pro starts
 * only once the partner's confirmation is recorded. TODO(giving-auto-renew): no auto-renew (G-R23).
 */
export function PlanSection({ organisation, onChange }: SectionProps) {
  const [state, setState] = useState<GivingPro | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState('');

  const read = useCallback(async () => {
    const result = await loadGivingPro(organisation.id);
    setState(result.ok ? result.data : null);
    // The plan moved (a payment confirmed, or a lapse): every section re-reads the organisation.
    if (result.ok && result.data.plan !== organisation.plan) {
      const fresh = await loadGivingOrganisation(organisation.id);
      if (fresh.ok) onChange(fresh.data);
    }
  }, [organisation.id, organisation.plan, onChange]);

  useEffect(() => {
    void loadGivingPro(organisation.id).then((result) =>
      setState(result.ok ? result.data : null),
    );
  }, [organisation.id]);

  if (state === undefined) return <Skeleton label={WORDS.loading} />;
  if (state === null)
    return <LoadFailed dense title={WORDS.loadFailed} onRetry={read} />;

  const view = givingPlanView(state, organisation.status);

  const buy = async (priceMinor: string) => {
    if (busy) return;
    setBusy(true);
    setLine('');
    const result = await startGivingPro(organisation.id, priceMinor);
    if (result.ok && result.data.checkoutUrl) {
      window.location.assign(result.data.checkoutUrl);
      return;
    }
    setBusy(false);
    if (result.ok) {
      await read();
      return;
    }
    setLine(REFUSALS[result.code] ?? WORDS.failed);
    if (result.code !== 'NETWORK') await read();
  };

  /** "Get Giving Pro for ₦7,000" or "Renew for ₦7,000", the amount in the money face. */
  const buyButton = (lead: string, priceMinor: string) => (
    <>
      <Button
        variant="continue"
        disabled={busy}
        aria-busy={busy}
        onClick={() => void buy(priceMinor)}
      >
        {busy ? (
          WORDS.starting
        ) : (
          <>
            {lead} <Money minor={priceMinor} />
          </>
        )}
      </Button>
      <p className="tm-hint">{WORDS.payNote}</p>
    </>
  );

  return (
    <div
      className="giving-plan"
      data-testid="giving-plan"
      data-plan={view.kind}
    >
      {view.kind === 'not_for_sale' ||
      view.kind === 'not_verified' ||
      view.kind === 'for_sale' ? (
        <>
          <p className="business-standing">
            <strong>{WORDS.freeTitle}</strong>
            <span>{WORDS.freeLine}</span>
          </p>
          <p>{WORDS.proLine}</p>
          {view.kind === 'not_for_sale' && (
            <p className="tm-hint">{WORDS.notForSale}</p>
          )}
          {view.kind === 'not_verified' && (
            <>
              <p className="giving-plan__price">
                <strong>
                  <Money minor={view.priceMinor} /> {WORDS.perMonth}
                </strong>
              </p>
              <p className="tm-hint">{WORDS.notVerified}</p>
            </>
          )}
          {view.kind === 'for_sale' && (
            <>
              {view.lapsedAt && (
                <p className="tm-hint">{WORDS.lapsed(dateOf(view.lapsedAt))}</p>
              )}
              <p className="giving-plan__price">
                <strong>
                  <Money minor={view.priceMinor} /> {WORDS.perMonth}
                </strong>
              </p>
              {buyButton(WORDS.buyLead, view.priceMinor)}
            </>
          )}
        </>
      ) : view.kind === 'confirming' ? (
        <Slip
          tone="waiting"
          title={WORDS.confirmingTitle}
          actions={
            <>
              {view.checkoutUrl && (
                <Button
                  variant="continue"
                  onClick={() => window.location.assign(view.checkoutUrl!)}
                >
                  {WORDS.continuePayment}
                </Button>
              )}
              <Button variant="secondary" onClick={() => void read()}>
                {WORDS.checkAgain}
              </Button>
            </>
          }
        >
          <p>{WORDS.confirmingBody}</p>
        </Slip>
      ) : view.kind === 'grace' ? (
        <Slip tone="unsure" title={WORDS.graceTitle} live="none">
          <p>{WORDS.graceBody(dateOf(view.graceEndsAt))}</p>
          {view.renewable &&
            view.priceMinor &&
            buyButton(WORDS.renewLead, view.priceMinor)}
        </Slip>
      ) : (
        <>
          <p className="business-standing">
            <strong>{WORDS.proTitle}</strong>
            <span>{WORDS.paidUntil(dateOf(view.endsAt))}</span>
          </p>
          {view.nextEndsAt ? (
            <p className="tm-hint">{WORDS.nextPaid(dateOf(view.nextEndsAt))}</p>
          ) : (
            <p className="tm-hint">
              {WORDS.graceAfter(dateOf(view.graceEndsAt))}
            </p>
          )}
          {view.renewable &&
            view.priceMinor &&
            buyButton(WORDS.renewLead, view.priceMinor)}
        </>
      )}
      {line && <StateLine tone="error">{line}</StateLine>}
    </div>
  );
}
