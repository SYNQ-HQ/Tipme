import type { ReactNode } from 'react';
import { SPECIAL_CHIPS } from '@/lib/landing/copy';
import { HeroPoster } from './hero-poster';

/**
 * The hero. The h1 and the lede are server HTML (the LCP). `claimSlot` is the claim form
 * (filled by the claim task), `noteSlot` the payment-mode note under it, `stageSlot` the 3D
 * canvas over the poster; each renders nothing when absent. The special-date chip is shown by
 * CSS on html[data-special] (set before first paint), so the server never guesses a date.
 */
export function Hero({
  claimSlot,
  noteSlot,
  stageSlot,
}: {
  claimSlot?: ReactNode;
  noteSlot?: ReactNode;
  stageSlot?: ReactNode;
}) {
  return (
    <div className="wrap" id="top">
      <section className="hero" aria-labelledby="h1">
        <div className="copy" data-par="0.22">
          <div className="spec" id="spec">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2z"
              />
            </svg>
            {(Object.keys(SPECIAL_CHIPS) as (keyof typeof SPECIAL_CHIPS)[]).map(
              (k) => (
                <span key={k} data-for={k}>
                  {SPECIAL_CHIPS[k]}
                </span>
              ),
            )}
          </div>
          <h1 id="h1">A little tip goes a long way.</h1>
          <p className="lede">
            One link and one QR code. People tip you in naira, dollars, euros or
            pounds, from their phone, with no app and no account.
          </p>
          {claimSlot}
          {noteSlot}
        </div>
        <div className="stage" id="stage" data-par="-0.08">
          <HeroPoster />
          {stageSlot}
        </div>
      </section>
    </div>
  );
}
