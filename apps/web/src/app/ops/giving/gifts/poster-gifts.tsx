'use client';
import { useId, useState, type FormEvent } from 'react';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Money } from '@/components/money';
import {
  GiantNaira,
  OpsCard,
  OpsTable,
  PosterHead,
} from '@/components/ops/ops-poster-parts';
import { OPS_GIFT_STATUS_WORDS } from '@/lib/giving/ops-api';
import { when } from '@/lib/ops-client';
import { opsTagClass } from '@/lib/ops-poster';
import { FactRow, GivingPills } from '../giving-poster-parts';
import { giftFacts, useGiftLookup } from './gift-parts';

// The admin Gift lookup in the poster style (plan 2026-12-14-ops-poster-giving). Not drawn in the
// reference: the found gift is a row in the calm card's table (.ot) that opens its sheet, as the
// drawn tables do. Presentation only: the reference check and the read are today's
// (gift-parts.tsx); the answer still never holds the giver's name, email or note.

const HI = 'Gift lookup';

export function PosterGifts() {
  const id = useId();
  const { error, busy, gift, find } = useGiftLookup();
  const [open, setOpen] = useState(false);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setOpen(false);
    void find(String(new FormData(event.currentTarget).get('reference') ?? ''));
  };

  return (
    <div className="dp ops-now ops-giving-poster">
      <PosterHead
        title="Gift lookup"
        chip="Gift lookup"
        hi={HI}
        big={<GiantNaira minor={gift ? gift.amountMinor : null} label={HI} />}
        say={{
          text: 'The giver’s name and note are never shown here, and their email only partly.',
          highlight: 'never shown here',
        }}
        sticker={{ kind: 'heart', tilt: -12 }}
      >
        <p className="ops-since dp-rl">
          Find a gift by the reference on the giver’s receipt.
        </p>
      </PosterHead>
      <GivingPills />
      <OpsCard title="Find a gift">
        <form className="ops-fields" onSubmit={submit} noValidate>
          <div className="ops-field">
            <label htmlFor={`${id}-reference`}>Gift reference</label>
            <input
              id={`${id}-reference`}
              name="reference"
              className="ops-inp"
              autoComplete="off"
              spellCheck={false}
              maxLength={20}
              aria-describedby={`${id}-reference-hint`}
            />
            <p id={`${id}-reference-hint`} className="ops-hint">
              Like TMG-7K2Q-9XJD.
            </p>
          </div>
          {error && (
            <p role="alert" className="ops-error">
              <strong>Not found.</strong> {error}
            </p>
          )}
          <div className="ops-acts">
            <button
              type="submit"
              className="dp-pill dp-pill-black"
              disabled={busy}
              aria-busy={busy}
            >
              Find gift
            </button>
          </div>
        </form>
      </OpsCard>
      {gift === null && (
        <OpsCard title="No gift with that reference">
          <p className="ops-mute">
            Check it against the receipt: every character counts.
          </p>
        </OpsCard>
      )}
      {gift && (
        <OpsCard title="Gift">
          <OpsTable
            label="Gift"
            head={['Reference', 'Amount', 'Status', 'Organisation', 'Started']}
            rows={[
              {
                key: gift.reference,
                cells: [
                  gift.reference,
                  <Money key="a" minor={gift.amountMinor} />,
                  <span
                    key="s"
                    className={opsTagClass(OPS_GIFT_STATUS_WORDS[gift.status])}
                  >
                    {OPS_GIFT_STATUS_WORDS[gift.status]}
                  </span>,
                  gift.organisation.name,
                  when(gift.createdAt),
                ],
                onOpen: () => setOpen(true),
                openLabel: `${gift.reference}. Open`,
              },
            ]}
          />
        </OpsCard>
      )}
      <PosterSheet
        open={open && !!gift}
        onClose={() => setOpen(false)}
        title={gift?.reference ?? 'Gift'}
        testId="ops-gift"
      >
        {gift && (
          <div className="ops-dps-page">
            {giftFacts(gift).map(([label, value]) => (
              <FactRow key={label} label={label}>
                {value}
              </FactRow>
            ))}
          </div>
        )}
      </PosterSheet>
    </div>
  );
}
