'use client';
import Link from 'next/link';
import { useId } from 'react';
import type { BusinessStatus } from '@tipme/contracts';
import { EmptySlip, Skeleton } from '@tipme/ui';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import { OwnPageCard } from '@/components/business/own-page-card';
import { VerifiedMoment } from '@/components/business/verified-moment';
import { WaitingSteps } from '@/components/business/waiting-steps';
import { PLAN_MISSING } from '@/lib/business/pro-plan';
import { PlanSection } from './plan-section';
import { orderBusinessSections } from './section-order';
import { BUSINESS_SECTIONS } from './sections';
import { useBusinessPage } from './use-business-page';

const STATUS_WORDS: Record<BusinessStatus, string> = {
  pending: 'Waiting to be verified',
  verified: 'Verified business',
  suspended: 'Paused by TipMe',
};

/**
 * The Business page (PR B0 shell). It lists what the signed-in person manages, with a picker when
 * there are several, and draws each lane's section from the registry once the business's detail
 * loads (B1). Until then it shows the business's name and that nothing is set up here yet.
 */
export function BusinessView() {
  const pickerId = useId();
  const {
    roles,
    chosen,
    setChosen,
    detail,
    logo,
    account,
    accountOnly,
    signup,
    sharesOn,
    onChange,
    manages,
    current,
    plan,
    missing,
    refresh,
  } = useBusinessPage();

  if (roles === undefined)
    return (
      <div className="dashboard-section business-page">
        <Skeleton label="Loading your business" />
      </div>
    );
  // The link names a business this person can't open: never another one's plan in its place.
  if (plan && missing)
    return (
      <div className="dashboard-section business-page">
        <EmptySlip
          title={PLAN_MISSING.title}
          action={<Link href="/dashboard/business">{PLAN_MISSING.act}</Link>}
        >
          <p>{PLAN_MISSING.body}</p>
        </EmptySlip>
      </div>
    );
  return (
    <div className="dashboard-section business-page">
      <header className="business-page__head">
        <div className="business-page__brand">
          {current && (
            <BusinessLogoTile
              name={detail?.name ?? current.name}
              src={logo}
              className="business-page__logo"
            />
          )}
          <h1>{detail?.name ?? current?.name ?? 'Business'}</h1>
        </div>
        {current && (
          <p className="tm-hint" data-testid="business-status">
            {STATUS_WORDS[detail?.status ?? current.status]}
          </p>
        )}
        {current && (detail?.status ?? current.status) !== 'verified' && (
          // Anyone may open a location page, the owner included. Until TipMe verifies the business
          // (or while it is paused) it reads only the "isn't taking tips" state (M11): say so.
          <p className="tm-hint" data-testid="business-preview-note">
            {(detail?.status ?? current.status) === 'suspended'
              ? `While TipMe has paused ${current.name}, `
              : `Until TipMe verifies ${current.name}, `}
            your location pages show “This business isn’t taking tips on TipMe
            right now.” to everyone, you included.
          </p>
        )}
      </header>
      {manages.length > 1 && (
        <div className="tm-field business-page__picker">
          <label htmlFor={pickerId}>Business</label>
          <select
            id={pickerId}
            className="tm-input"
            value={chosen ?? ''}
            onChange={(event) => setChosen(event.target.value)}
          >
            {manages.map((entry) => (
              <option key={entry.businessId} value={entry.businessId}>
                {entry.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {!current ? (
        <EmptySlip
          title="You don’t manage a business on TipMe."
          action={
            roles ? (
              <Link href="/dashboard/business/apply">Create your business</Link>
            ) : undefined
          }
        >
          <p>When you do, its locations, team and codes show here.</p>
        </EmptySlip>
      ) : detail ? (
        <>
          {signup && detail.you.celebrate && (
            <VerifiedMoment business={detail} />
          )}
          {signup && detail.status === 'pending' && (
            <WaitingSteps
              business={detail}
              email={account?.email ?? null}
              sharesOn={sharesOn}
            />
          )}
          {signup && accountOnly && detail.you.role === 'owner' && (
            <OwnPageCard businessName={detail.name} />
          )}
          {orderBusinessSections(BUSINESS_SECTIONS, sharesOn)
            .filter(
              (section) =>
                section.needs !== 'owner' || detail.you.role === 'owner',
            )
            .map(({ id, title, Card }) => (
              <section
                key={id}
                id={id}
                aria-labelledby={`${id}-title`}
                className="business-section"
              >
                <h2 id={`${id}-title`}>{title}</h2>
                <Card business={detail} onChange={onChange} />
              </section>
            ))}
          {detail.usage && (
            <PlanSection
              key={detail.id}
              business={detail}
              onChanged={refresh}
            />
          )}
        </>
      ) : (
        <EmptySlip title="Nothing to set up here yet.">
          <p>Your business’s locations, team and codes will show here.</p>
        </EmptySlip>
      )}
    </div>
  );
}
