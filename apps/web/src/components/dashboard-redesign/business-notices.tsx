'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import type { BusinessDetail } from '@tipme/contracts';
import { HandleClaim } from '@/components/account/handle-claim';
import { useOwnPageOffer } from '@/components/business/own-page-card';
import { businessHref } from '@/lib/business/pro-api';
import { longDateOf } from '@/lib/lagos-time';
import { freeNotice } from '@/lib/redesign-business';
import { apiFetch } from '@/lib/session-client';
import type { PlanModel } from './business-plan';
import { Steps } from './parts';
import { SetSheet } from './settings-parts';

export const printHref = (businessId: string) =>
  `/dashboard/business/codes/print?${new URLSearchParams({ business: businessId })}`;

/** What stands in the business's way, or what just changed: said once, above every part. */
export function BusinessNotices({
  business,
  staff,
  sharesOn,
  signup,
  plan,
  onBuy,
  onChoose,
}: {
  business: BusinessDetail;
  staff: number | null;
  sharesOn: boolean;
  signup: boolean;
  plan: PlanModel | null;
  onBuy: () => void;
  onChoose: () => void;
}) {
  const owner = business.you.role === 'owner';
  const here = businessHref(business.id);
  // Seen once: it stays for this visit, though the business read again no longer says so.
  const [celebrate] = useState(signup && business.you.celebrate === true);
  useEffect(() => {
    if (celebrate)
      void apiFetch(`/v1/me/businesses/${business.id}/verified-seen`, {
        method: 'POST',
        body: {},
      });
  }, [celebrate, business.id]);

  if (business.status === 'pending')
    return (
      <section className="dr-panel dr-biz__wait">
        <h2>What happens next</h2>
        <Steps
          steps={[
            {
              label: 'Sent to TipMe',
              small: longDateOf(business.appliedAt),
              state: 'done',
            },
            {
              label: 'TipMe checks your details',
              small: 'We may email you a question.',
              state: 'next',
            },
            { label: 'Your codes go live', small: '', state: 'next' },
          ]}
        />
        <p className="dr-soft">
          {owner && sharesOn
            ? 'You can add your logo, bank and staff now.'
            : 'You can add your logo and staff now.'}
        </p>
        <div className="dr-acts">
          <a className="dr-btn dr-btn--purple" href="#team">
            Invite staff
          </a>
          {owner && sharesOn && (
            <a className="dr-btn dr-btn--quiet" href="#money">
              Add your bank
            </a>
          )}
        </div>
      </section>
    );
  if (business.status === 'suspended')
    return (
      <Slip title="TipMe paused this business." alert>
        {business.suspendedReason ? `${business.suspendedReason} ` : ''}Your
        pages don’t take tips for now.{' '}
        <Link className="dr-biz__link" href="/dashboard/help">
          Contact TipMe
        </Link>
      </Slip>
    );

  const told = freeNotice({
    free: business.freeLimits,
    staff,
    lapsedAt: business.proLapsedAt ?? null,
    graceEndsAt: plan?.graceEndsAt ?? null,
  });
  return (
    <>
      {celebrate && (
        <Slip
          title={`${business.name} is live`}
          acts={
            <>
              <Link
                className="dr-btn dr-btn--black dr-btn--small"
                href={printHref(business.id)}
              >
                Print codes
              </Link>
              <Link
                className="dr-btn dr-btn--quiet dr-btn--small"
                href={`${here}#team`}
              >
                Invite staff
              </Link>
            </>
          }
        >
          Print your code and invite your staff.
        </Slip>
      )}
      {told && (
        <Slip
          title={told.title}
          acts={
            owner && (
              <>
                {plan?.canBuy ? (
                  <button
                    type="button"
                    className="dr-btn dr-btn--black dr-btn--small"
                    onClick={onBuy}
                  >
                    {told.kind === 'grace' ? 'Pay now' : 'Renew Business Pro'}
                  </button>
                ) : (
                  <a
                    className="dr-btn dr-btn--black dr-btn--small"
                    href="#plan"
                  >
                    See your plan
                  </a>
                )}
                {business.freeLimits?.overLimit && (
                  <button
                    type="button"
                    className="dr-btn dr-btn--quiet dr-btn--small"
                    onClick={onChoose}
                  >
                    {told.kind === 'grace'
                      ? 'Choose who stays on'
                      : 'Choose who takes tips'}
                  </button>
                )}
              </>
            )
          }
        >
          {told.body}
        </Slip>
      )}
    </>
  );
}

function Slip({
  title,
  alert,
  acts,
  children,
}: {
  title: string;
  alert?: boolean;
  acts?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      className="dr-panel dr-biz__slip"
      role={alert ? 'alert' : 'status'}
      data-testid="business-notice"
    >
      <p>
        <b>{title}</b> {children}
      </p>
      {acts && <div className="dr-acts">{acts}</div>}
    </section>
  );
}

/** A login with only a business is offered a page of its own; "Not now" hides it for 90 days. */
export function OwnPageOffer() {
  const router = useRouter();
  const { hidden, notNow } = useOwnPageOffer();
  const [claiming, setClaiming] = useState(false);
  if (hidden) return null;
  return (
    <section className="dr-card dr-biz__own">
      <p className="dr-lead">Want tips yourself?</p>
      <p className="dr-quiet">Turn on your own page with this same sign-in.</p>
      <div className="dr-acts">
        <button
          type="button"
          className="dr-btn dr-btn--white dr-btn--small"
          onClick={() => setClaiming(true)}
        >
          Turn on your page
        </button>
        <button type="button" className="dr-btn dr-btn--small" onClick={notNow}>
          Not now
        </button>
      </div>
      {claiming && (
        <SetSheet title="Your own page" onClose={() => setClaiming(false)}>
          <div className="dr-biz__claim">
            <HandleClaim
              onClaimed={() => router.replace('/dashboard/welcome')}
            />
          </div>
        </SetSheet>
      )}
    </section>
  );
}
