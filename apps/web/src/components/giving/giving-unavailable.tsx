import { GIVING_COPY } from '@tipme/contracts/copy';
import { ActionLink } from '@tipme/ui';
import { QuietScreen } from '@/components/quiet-screen';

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

/**
 * An address with no organisation behind it (or the `giving` switch off). Rendered, not thrown, as
 * a person's page does (people/[handle]/page.tsx): the status is 200 either way once the page
 * streams, and a thrown not-found leaves the page blank without scripts.
 */
export function GivingNotFound() {
  return (
    <QuietScreen
      title={GIVING_COPY.page.notFoundTitle}
      action={
        <ActionLink variant="continue" href="/">
          {GIVING_COPY.page.goToTipMe}
        </ActionLink>
      }
    >
      <p>{GIVING_COPY.page.notFoundHelp}</p>
    </QuietScreen>
  );
}
