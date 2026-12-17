'use client';
import { useId, type FormEvent } from 'react';
import { Button, Card, EmptyWell, InputField, Slip } from '@tipme/ui';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { giftFacts, useGiftLookup } from './gift-parts';
import { PosterGifts } from './poster-gifts';

/**
 * A gift by its reference, for support (Task 16, spec §8): the giver reads it from their receipt.
 * The answer never holds the giver's name, email or note: only the masked email hint stored with
 * the gift, so staff can match it to whoever wrote in.
 */
export default function GivingGiftLookupPage() {
  // The dashboard_poster switch on: the poster Gift lookup (plan 2026-12-14-ops-poster-giving),
  // with the same check and read.
  if (useOpsPosterOn()) return <PosterGifts />;
  return <TodaysGiftLookup />;
}

function TodaysGiftLookup() {
  const id = useId();
  const { error, busy, gift, find: lookUp } = useGiftLookup();

  const find = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await lookUp(
      String(new FormData(event.currentTarget).get('reference') ?? ''),
    );
  };

  return (
    <section
      className="dashboard-section ops-page-body"
      aria-labelledby={`${id}-title`}
    >
      <h1 id={`${id}-title`}>Gift lookup</h1>
      <p className="tm-hint">
        Find a gift by the reference on the giver’s receipt. The giver’s name
        and note are never shown here, and their email only partly.
      </p>
      <form className="ops-reason" onSubmit={(e) => void find(e)} noValidate>
        <InputField
          id={`${id}-reference`}
          name="reference"
          label="Gift reference"
          hint="Like TMG-7K2Q-9XJD."
          autoComplete="off"
          spellCheck={false}
          maxLength={20}
        />
        {error && (
          <Slip dense tone="error" title="Not found">
            {error}
          </Slip>
        )}
        <Button
          variant="continue"
          type="submit"
          disabled={busy}
          aria-busy={busy}
        >
          Find gift
        </Button>
      </form>
      {gift === null && (
        <EmptyWell title="No gift with that reference">
          Check it against the receipt: every character counts.
        </EmptyWell>
      )}
      {gift && (
        <Card className="settings-section ops-section">
          <section aria-labelledby={`${id}-gift`} data-testid="ops-gift">
            <h2 id={`${id}-gift`}>{gift.reference}</h2>
            <dl className="ops-facts">
              {giftFacts(gift).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value ?? '—'}</dd>
                </div>
              ))}
            </dl>
          </section>
        </Card>
      )}
    </section>
  );
}
