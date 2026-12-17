'use client';
import { useCallback, useRef, useState } from 'react';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { can, useOpsAccess } from '@/lib/ops-client';
import { Brms } from './brms';
import { PosterReferrals } from './poster-referrals';
import { Flags } from './flags';
import { ReferrerCard } from './referrer-card';
import { Rule } from './rule';
import type { Referrer } from './ops-referrals-helpers';

/**
 * Ops → Referrals (spec 2026-12-08-referral-links-design §8). Everyone here holds `referrals.view`:
 * BRMs and their counts by date range, any referrer's referrals with basis, stages and flags, the
 * flag queue, the qualifying rule and a BRM's CSV for HR. Changes need `referrals.manage`; without
 * it their controls are not drawn (the server checks every call anyway). Excluding a referral and
 * changing its referrer wait for a second person. No rewards are worked out anywhere here.
 */
export default function ReferralsOpsPage() {
  // The dashboard_poster switch on: the poster Referrals (plan 2026-12-14-ops-poster-people), with
  // the same reads and changes.
  if (useOpsPosterOn()) return <PosterReferrals />;
  return <TodaysReferrals />;
}

function TodaysReferrals() {
  const access = useOpsAccess();
  const manage = can(access, 'referrals.manage');
  const [referrer, setReferrer] = useState<Referrer | null>(null);
  // Any change: the BRM counts, the open referrer and the flag queue read again.
  const [round, setRound] = useState(0);
  const changed = useCallback(() => setRound((n) => n + 1), []);
  const referrerCard = useRef<HTMLHeadingElement>(null);
  const open = (next: Referrer) => {
    setReferrer(next);
    requestAnimationFrame(() => referrerCard.current?.focus());
  };
  return (
    <section className="dashboard-section ops-page-body ops-referrals">
      <h1>Referrals</h1>
      <p>
        Brand relationship managers (BRMs) and their counts, anyone’s referrals,
        the flags to look at and when a referral qualifies. Nothing here works
        out a reward.
      </p>
      <Brms manage={manage} round={round} onOpen={open} onChanged={changed} />
      <ReferrerCard
        manage={manage}
        referrer={referrer}
        round={round}
        onPick={open}
        onChanged={changed}
        heading={referrerCard}
      />
      <Flags manage={manage} round={round} onOpen={open} onChanged={changed} />
      <Rule manage={manage} />
    </section>
  );
}
