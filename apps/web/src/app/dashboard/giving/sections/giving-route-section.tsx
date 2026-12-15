'use client';
import { GIVING_ROUTE_COPY } from '@tipme/contracts/copy';
import { Button, Skeleton, StateLine } from '@tipme/ui';
import type { RouteCardAction } from '@/lib/giving/giving-route-card';
import type { SectionProps } from '../giving-shell';
import { useGivingRoute } from './use-giving-route';

const COPY = GIVING_ROUTE_COPY.dashboard;
const BUTTON: Record<RouteCardAction, string> = {
  set_up: COPY.account.setUp,
  continue: COPY.account.continue,
  check_again: COPY.account.checkAgain,
};

/**
 * "How gifts reach you" (Giving phase 2, slice 2): the route TipMe set for the organisation, which
 * only TipMe can change, and the organisation's own account with its one next step. Its read and
 * actions are useGivingRoute(), shared with the poster section.
 */
export function RouteSection({ organisation }: SectionProps) {
  const { view, card, line, busy, retry, act } = useGivingRoute(organisation);

  if (view === undefined) return <Skeleton label={COPY.title} />;
  if (view === null || card === null)
    return (
      <div className="business-details">
        {line.text && <StateLine tone="error">{line.text}</StateLine>}
        <Button variant="secondary" onClick={retry}>
          {COPY.account.checkAgain}
        </Button>
      </div>
    );

  return (
    <div className="business-details giving-route">
      <p>{card.line}</p>
      <p className="tm-hint">{COPY.setByTipme}</p>
      {card.account && (
        <p data-testid="giving-route-account">{card.account.text}</p>
      )}
      {card.account?.action && (
        <div className="giving-actions">
          <Button
            variant={
              card.account.action === 'check_again' ? 'secondary' : 'continue'
            }
            disabled={busy}
            onClick={() => void act(card.account!.action!)}
          >
            {BUTTON[card.account.action]}
          </Button>
        </div>
      )}
      <StateLine tone={line.tone}>{line.text}</StateLine>
    </div>
  );
}
