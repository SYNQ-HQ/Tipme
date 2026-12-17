'use client';
import type { CSSProperties, ReactNode } from 'react';
import { GIVING_ROUTE_COPY } from '@tipme/contracts/copy';
import { Skeleton } from '@tipme/ui';
import type { SectionHandles } from '@/app/dashboard/giving/giving-shell';
import { useGivingRoute } from '@/app/dashboard/giving/sections/use-giving-route';
import type { RouteCardAction } from '@/lib/giving/giving-route-card';
import { routeTone, routeWord } from '@/lib/poster-giving-route';
import { Slip } from './poster-giving-setup-parts';

// The poster "How gifts reach you" (the Giving board's G14, 15 Dec 2026), the body of its row under
// the Giving home's "Set up.", for the owner and HQ admins of a verified organisation (today's
// section list), on the base scene. Its route's name is big ("You collect" or "Direct", approved
// with the board); the sentence under it is today's. Presentation only: the read, the owner-only
// set-up and continue, Check again and every refusal are today's (useGivingRoute).

const COPY = GIVING_ROUTE_COPY.dashboard;
const BUTTON: Record<RouteCardAction, string> = {
  set_up: COPY.account.setUp,
  continue: COPY.account.continue,
  check_again: COPY.account.checkAgain,
};

function Body({ children }: { children: ReactNode }) {
  return <div className="dpgu">{children}</div>;
}

export function PosterRoute({ organisation }: SectionHandles) {
  const { view, card, line, busy, retry, act } = useGivingRoute(organisation);

  if (view === undefined)
    return (
      <Body>
        <Skeleton label={COPY.title} />
      </Body>
    );
  if (view === null || card === null)
    return (
      <Body>
        <Slip
          tone="error"
          actions={
            <button
              type="button"
              className="dp-pill dpgu-sm dpgu-pill-ghost"
              onClick={retry}
            >
              {COPY.account.checkAgain}
            </button>
          }
        >
          {line.text && <span role="alert">{line.text}</span>}
        </Slip>
      </Body>
    );

  const word = routeWord(view.route);
  const action = card.account?.action ?? null;
  return (
    <Body>
      <div className="dpgu dpgu-card">
        <p
          className="dpgu-word"
          data-testid="giving-route-word"
          style={{ '--n': word.length } as CSSProperties}
        >
          {word}
        </p>
        <p className="dpgu-route">{card.line}</p>
        <p className="dpgu-hint">{COPY.setByTipme}</p>
      </div>
      {card.account && view.directAccount && (
        <Slip
          tone={routeTone(view.directAccount.state)}
          actions={
            action && (
              <button
                type="button"
                className={`dp-pill dpgu-sm ${action === 'check_again' ? 'dpgu-pill-ghost' : 'dpgu-pill-p'}`}
                disabled={busy}
                onClick={() => void act(action)}
              >
                {BUTTON[action]}
              </button>
            )
          }
        >
          <span data-testid="giving-route-account">{card.account.text}</span>
        </Slip>
      )}
      <p
        className={`dpgu-status${line.tone === 'error' ? ' dpgu-bad' : ''}`}
        role={line.tone === 'error' ? 'alert' : 'status'}
      >
        {line.text}
      </p>
    </Body>
  );
}
