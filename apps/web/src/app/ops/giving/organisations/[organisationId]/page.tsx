'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Badge, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import { ActionOutcome } from '@/components/ops/action-outcome';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { useWebOrigin } from '@/lib/business/codes-api';
import { OPS_GIVING_STATUS_WORDS } from '@/lib/giving/ops-api';
import { OrgMoneyPanel } from './org-money-panel';
import { OrgChanges, OrgSections, useGivingOrganisation } from './org-parts';
import { PosterOrganisation } from './poster-organisation';

/**
 * One Giving organisation for staff (Task 16, spec §6.7): masked facts, a reveal with a reason,
 * where its verification stands, its branches and admins, and Task 5's changes (verify, pause,
 * restore), each with a reason and audited. Follows `/ops/businesses/[businessId]`. Reveal details
 * (spec 2026-12-10) shows, for one reason and one fresh code, the full contact, the contact person,
 * the note on authority and each document as a preview; every document opened is its own audit.
 */
export default function OpsGivingOrganisationPage() {
  // The dashboard_poster switch on: the poster organisation (plan 2026-12-14-ops-poster-giving),
  // with the same reads, reveal and changes.
  if (useOpsPosterOn()) return <PosterOrganisation />;
  return <TodaysOrganisation />;
}

function TodaysOrganisation() {
  const { organisationId } = useParams<{ organisationId: string }>();
  // This copy of TipMe's host (staging staff see staging's), never production's written in.
  const webHost = useWebOrigin().replace(/^https?:\/\//, '');
  const view = useGivingOrganisation(organisationId);
  const { org, missing, outcome } = view;

  if (missing === 'not_found')
    return (
      <section className="dashboard-section ops-page-body">
        <p>
          <Link href="/ops/giving">← All organisations</Link>
        </p>
        <EmptyWell title="No such organisation">
          It may have been typed wrong. Find it from the list.
        </EmptyWell>
      </section>
    );
  if (missing === 'failed')
    return (
      <section className="dashboard-section ops-page-body">
        <Slip tone="error" title="Couldn’t load this organisation" dense>
          Check your connection and reload the page.
        </Slip>
      </section>
    );
  if (!org) return <Skeleton label="Loading the organisation" />;

  return (
    <section
      className="dashboard-section ops-page-body"
      aria-labelledby="giving-organisation-title"
    >
      <p>
        <Link href="/ops/giving">← All organisations</Link>
      </p>
      <h1 id="giving-organisation-title">{org.name}</h1>
      <p>
        <Badge className={`ops-giving-status--${org.status}`}>
          {OPS_GIVING_STATUS_WORDS[org.status]}
        </Badge>{' '}
        <span className="tm-hint">
          {webHost}/give/{org.slug}
        </span>
      </p>
      {outcome && <ActionOutcome outcome={outcome} />}

      <OrgSections organisationId={organisationId} view={{ ...view, org }} />
      <OrgChanges view={{ ...view, org }} />
      <OrgMoneyPanel organisationId={organisationId} />
    </section>
  );
}
