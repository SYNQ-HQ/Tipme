'use client';
import Link from 'next/link';
import { useId, useState, type FormEvent } from 'react';
import type { OpsGiftRow } from '@tipme/contracts';
import { Button, Card, EmptyWell, InputField, Slip } from '@tipme/ui';
import { Money } from '@/components/money';
import {
  isGiftReference,
  lookUpGift,
  OPS_GIFT_METHOD_WORDS,
  OPS_GIFT_STATUS_WORDS,
} from '@/lib/giving/ops-api';
import { refusalWords } from '@/lib/ops-answers';
import { when } from '@/lib/ops-client';

/**
 * A gift by its reference, for support (Task 16, spec §8): the giver reads it from their receipt.
 * The answer never holds the giver's name, email or note: only the masked email hint stored with
 * the gift, so staff can match it to whoever wrote in.
 */
export default function GivingGiftLookupPage() {
  const id = useId();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // undefined: nothing asked yet; null: no gift has that reference.
  const [gift, setGift] = useState<OpsGiftRow | null | undefined>(undefined);

  const find = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const reference = String(
      new FormData(event.currentTarget).get('reference') ?? '',
    ).trim();
    if (!isGiftReference(reference)) {
      setGift(undefined);
      return setError('Write the whole reference, like TMG-7K2Q-9XJD.');
    }
    setBusy(true);
    setError('');
    const result = await lookUpGift(reference);
    setBusy(false);
    if (!result.ok) {
      setGift(undefined);
      return setError(refusalWords(result));
    }
    setGift(result.data);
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
              {(
                [
                  ['Amount', <Money key="amount" minor={gift.amountMinor} />],
                  ['Status', OPS_GIFT_STATUS_WORDS[gift.status]],
                  [
                    'Organisation',
                    <Link
                      key="organisation"
                      href={`/ops/giving/organisations/${gift.organisation.id}`}
                    >
                      {gift.organisation.name}
                    </Link>,
                  ],
                  ['Branch', gift.branch],
                  ['Category', gift.category],
                  [
                    'Paid by',
                    gift.method ? OPS_GIFT_METHOD_WORDS[gift.method] : null,
                  ],
                  [
                    'Route',
                    gift.route === 'collect'
                      ? 'You collect'
                      : 'Account collects',
                  ],
                  [
                    'Fee',
                    gift.feeMinor === null ? null : (
                      <Money key="fee" minor={gift.feeMinor} />
                    ),
                  ],
                  [
                    'To the organisation',
                    gift.organisationMinor === null ? null : (
                      <Money
                        key="to-organisation"
                        minor={gift.organisationMinor}
                      />
                    ),
                  ],
                  ['Booked', gift.booked ? 'Booked' : 'Not booked'],
                  ['Started', when(gift.createdAt)],
                  [
                    'Payment read back',
                    gift.verifiedAt ? when(gift.verifiedAt) : 'Not yet',
                  ],
                  ['Receipt email', gift.emailHint ?? 'None kept'],
                ] as [string, React.ReactNode][]
              ).map(([label, value]) => (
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
