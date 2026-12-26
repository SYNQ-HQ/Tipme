'use client';
import Link from 'next/link';
import type { BusinessDetail } from '@tipme/contracts';
import { useBusinessProRead } from '@/components/business/use-business-pro-read';
import { PLAN_HASH } from '@/lib/business/pro-api';
import { lapseCopy } from '@/lib/business/pro-plan';
import { BusinessSlip } from './slip';

/**
 * "Business Pro ended on …" over the business home (board BP2.5): owners with the way to renew, a
 * location manager the same line without it. Nothing while Business Pro runs, never ran, or is off.
 */
export function LapseNotice({ business }: { business: BusinessDetail }) {
  return business.proLapsedAt && business.plan === 'free' && business.usage ? (
    <Lapsed
      business={business}
      lapsedAt={business.proLapsedAt}
      usage={business.usage}
    />
  ) : null;
}

function Lapsed({
  business,
  lapsedAt,
  usage,
}: {
  business: BusinessDetail;
  lapsedAt: string;
  usage: NonNullable<BusinessDetail['usage']>;
}) {
  const pro = useBusinessProRead(business.id);
  const copy = lapseCopy({
    lapsedAt,
    usage,
    owner: business.you.role === 'owner',
    pro: pro ?? null,
    free: business.freeLimits,
  });
  return (
    <BusinessSlip
      tone="waiting"
      title={copy.title}
      actions={copy.act ? [{ label: copy.act, href: PLAN_HASH }] : []}
      testId="business-lapsed"
    >
      {copy.body}
    </BusinessSlip>
  );
}

/** The way to the Plan screen, last on the business home. Absent while Business Pro is off. */
export function PlanCard({ business }: { business: BusinessDetail }) {
  const { usage, plan } = business;
  if (!usage) return null;
  return (
    <section
      aria-labelledby="your-plan-title"
      className="business-section dpb-card dpb-sec"
    >
      <h2 id="your-plan-title" className="dpb-h2">
        Plan
      </h2>
      <p className="dpb-note">
        {business.name} is on {plan === 'pro' ? 'Business Pro' : 'Free'}:{' '}
        {usage.staff.used} of {usage.staff.limit} staff spots used, invitations
        included, and {usage.locations.used} of {usage.locations.limit}{' '}
        {usage.locations.limit === 1 ? 'place' : 'places'}.
      </p>
      <Link className="tm-button tm-button--secondary" href={PLAN_HASH}>
        {plan === 'free' && business.you.role === 'owner'
          ? 'See Business Pro'
          : 'See the plan'}
      </Link>
    </section>
  );
}
