import { GIVING_COPY } from '@tipme/contracts/copy';

/**
 * An organisation's page while it can't take gifts (spec §6.2): waiting to be verified, or paused
 * by TipMe. One message for both, so nothing about why is revealed, and no way to start a gift.
 */
export function GivingUnavailable({ organisation }: { organisation: string }) {
  return (
    <section
      className="give-panel giving-unavailable"
      aria-labelledby="giving-unavailable"
    >
      <h2 id="giving-unavailable" className="give-panel__title">
        {GIVING_COPY.notTakingGifts(organisation)}
      </h2>
      <p className="give-panel__lead">{GIVING_COPY.page.unavailableHelp}</p>
    </section>
  );
}
