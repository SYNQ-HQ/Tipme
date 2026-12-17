'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { OpsGiftRow } from '@tipme/contracts';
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
 * The gift lookup (Task 16, spec §8), lifted unchanged out of today's page so it and the poster
 * (plan 2026-12-14-ops-poster-giving) share one path: the whole reference checked first, then the
 * read. `gift` is undefined before anything is asked and null when no gift has that reference.
 */
export function useGiftLookup() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [gift, setGift] = useState<OpsGiftRow | null | undefined>(undefined);

  const find = async (typed: string) => {
    const reference = typed.trim();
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

  return { error, busy, gift, find };
}

/** Today's facts about a gift, in today's order and words; null shows as a dash. */
export function giftFacts(gift: OpsGiftRow): [string, React.ReactNode][] {
  return [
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
    ['Paid by', gift.method ? OPS_GIFT_METHOD_WORDS[gift.method] : null],
    ['Route', gift.route === 'collect' ? 'You collect' : 'Account collects'],
    [
      'Fee',
      gift.feeMinor === null ? null : <Money key="fee" minor={gift.feeMinor} />,
    ],
    [
      'To the organisation',
      gift.organisationMinor === null ? null : (
        <Money key="to-organisation" minor={gift.organisationMinor} />
      ),
    ],
    ['Booked', gift.booked ? 'Booked' : 'Not booked'],
    ['Started', when(gift.createdAt)],
    ['Payment read back', gift.verifiedAt ? when(gift.verifiedAt) : 'Not yet'],
    ['Receipt email', gift.emailHint ?? 'None kept'],
  ];
}
