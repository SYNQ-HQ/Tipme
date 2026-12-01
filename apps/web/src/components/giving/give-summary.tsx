'use client';

import { useEffect, useState } from 'react';
import type { PublicGivingPage } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Button, Slip } from '@tipme/ui';
import { summaryLines, type GiveDraft } from '@/lib/giving/give-flow';

/**
 * The summary shown before paying (spec §6.1 step 5): who the gift goes to (with the branch), the
 * amount, a fee line only when the giver pays a fee (`giverFeeMinor > 0n`; none until O2, and none
 * when TipMe pays it under a Giving fee waiver) and the total, then "Give ₦…", which starts
 * the gift (Task 18) and opens our payment partner's page. `onGive` resolves true when it is leaving
 * for that page (the button stays busy), false when the gift didn't start (`error` says why). The
 * look preview passes `giveEnabled={false}`. An organisation that can't take gifts never shows it.
 */
export function GiveSummary({
  page,
  draft,
  giverFeeMinor,
  giveEnabled,
  onGive,
  error = '',
}: {
  page: PublicGivingPage;
  draft: GiveDraft;
  /** What the giver pays on top of the amount; the start sends the same total (Task 19). */
  giverFeeMinor: bigint;
  giveEnabled: boolean;
  onGive: (draft: GiveDraft) => Promise<boolean>;
  error?: string;
}) {
  const [giving, setGiving] = useState(false);
  // Back from our payment partner's page may restore this page from the back/forward cache, still
  // busy (as appreciation-form.tsx handles for tips). Ready again; the gift key in GiveForm is kept,
  // so Give again is the same gift, never a second one.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) setGiving(false);
    };
    addEventListener('pageshow', restored);
    return () => removeEventListener('pageshow', restored);
  }, []);
  const lines = summaryLines(draft, page, giverFeeMinor);
  const name = page.organisation.name;
  return (
    <div className="give-summary" data-testid="give-summary">
      {/* A no-break space after each "·": a line may break before "· part", never after the dot. */}
      <p className="give-summary__to">
        {lines.payingTo.replaceAll(' · ', ' ·\u00a0')}
      </p>
      <dl className="give-summary__lines">
        <div>
          <dt>{GIVING_COPY.page.amountLine}</dt>
          <dd className="money">{lines.amount}</dd>
        </div>
        {lines.fee !== null && (
          <div>
            <dt>{GIVING_COPY.page.feeLine}</dt>
            <dd className="money">{lines.fee}</dd>
          </div>
        )}
        <div className="give-summary__total">
          <dt>{GIVING_COPY.page.totalLine}</dt>
          <dd className="money">{lines.total}</dd>
        </div>
      </dl>
      {page.organisation.takingGifts ? (
        <>
          <Button
            className="give-summary__give"
            disabled={!giveEnabled || giving}
            aria-describedby={giveEnabled ? undefined : 'give-not-open'}
            aria-busy={giving || undefined}
            onClick={() => {
              setGiving(true);
              void onGive(draft).then(
                (leaving) => {
                  if (!leaving) setGiving(false);
                },
                () => setGiving(false),
              );
            }}
          >
            {giving ? GIVING_COPY.page.giving : GIVING_COPY.give(lines.total)}
          </Button>
          {error && (
            <Slip tone="error" title={GIVING_COPY.page.giveFailedTitle}>
              {error}
            </Slip>
          )}
          {!giveEnabled && (
            <p id="give-not-open" className="give-summary__note">
              {GIVING_COPY.page.giveNotOpen}
            </p>
          )}
        </>
      ) : (
        <p className="give-summary__note" role="status">
          {GIVING_COPY.notTakingGifts(name)}
        </p>
      )}
    </div>
  );
}
