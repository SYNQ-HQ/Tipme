'use client';
import Link from 'next/link';
import { useId } from 'react';
import { Badge, Button, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import { ActionOutcome } from '@/components/ops/action-outcome';
import { GivingAskMore } from '@/components/ops/giving-ask-more';
import { useOpsPosterOn } from '@/components/ops/ops-poster-frame';
import { ReasonAction } from '@/components/ops/reason-action';
import {
  OPS_GIVING_QUEUE_FILTERS,
  OPS_GIVING_STATUS_WORDS,
  OPS_GIVING_VERIFICATION_WORDS,
} from '@/lib/giving/ops-api';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { PosterVerifications } from './poster-verifications';
import { useGivingQueue, type QueueFilter } from './use-giving-queue';

/**
 * Organisations waiting to be verified (Task 16, ruling G-R41), on Task 5's queue: oldest sent
 * first, a page at a time (fix round 1, I2), so the longest wait is always on top. Neutral about
 * how verification happens: O1 is open, and organisations may later verify through the payment
 * partner. Verifying is Task 5's serious action (`giving.manage`): it waits for a second person, or
 * a lone admin acts alone; asking for more is one person (I1). Documents open on the organisation
 * page, from Reveal details (spec 2026-12-10). TODO(O1): a documents column here comes with the O1
 * amendment.
 */
export default function GivingVerificationsPage() {
  // The dashboard_poster switch on: the poster Verifications (plan 2026-12-14-ops-poster-giving),
  // with the same queue, Verify and Ask for more.
  if (useOpsPosterOn()) return <PosterVerifications />;
  return <TodaysVerifications />;
}

function TodaysVerifications() {
  const id = useId();
  const access = useOpsAccess();
  const {
    filter,
    setFilter,
    rows,
    more,
    failed,
    loadingMore,
    moreFailed,
    outcome,
    showMore,
    verify,
    askedMore,
  } = useGivingQueue();
  const manage = can(access, 'giving.manage');

  return (
    <section
      className="dashboard-section ops-page-body"
      aria-labelledby={`${id}-title`}
    >
      <h1 id={`${id}-title`}>Verifications</h1>
      <p className="tm-hint">
        Organisations waiting to be verified, the longest wait first. How
        organisations are verified isn’t settled yet: it may later happen
        through our payment partner, Bachs. Verify one here only once its
        details were sent and you’ve checked them, or ask it for more
        information.
      </p>
      <div className="ops-filters">
        <div className="tm-field">
          <label htmlFor={`${id}-state`}>Show</label>
          <select
            id={`${id}-state`}
            className="tm-input"
            value={filter}
            onChange={(event) => setFilter(event.target.value as QueueFilter)}
          >
            {OPS_GIVING_QUEUE_FILTERS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      {outcome && <ActionOutcome outcome={outcome} />}
      {failed && (
        <Slip tone="error" title="Couldn’t load the queue" dense>
          Check your connection and reload the page.
        </Slip>
      )}
      {!rows && !failed && <Skeleton label="Loading the queue" />}
      {rows?.length === 0 && (
        <EmptyWell title="Nobody is waiting">
          {filter === 'submitted'
            ? 'No organisation is waiting for staff.'
            : 'No organisation was asked for more and hasn’t answered.'}
        </EmptyWell>
      )}
      {rows && rows.length > 0 && (
        <ul className="ops-list" data-testid="ops-giving-verifications">
          {rows.map((row) => {
            const status = row.changed?.status ?? 'pending';
            const state = row.changed?.state ?? row.state;
            return (
              <li key={row.verificationId} className="ops-row">
                <span className="ops-row__head">
                  <Link
                    href={`/ops/giving/organisations/${row.organisationId}`}
                  >
                    <strong>{row.name}</strong>
                  </Link>
                  <Badge className={`ops-giving-status--${status}`}>
                    {OPS_GIVING_STATUS_WORDS[status]}
                  </Badge>
                </span>
                <span>
                  /give/{row.slug} · {row.contactEmailMasked}
                </span>
                <span className="tm-hint">
                  {OPS_GIVING_VERIFICATION_WORDS[state]}
                  {row.submittedAt ? ` · sent ${when(row.submittedAt)}` : ''}
                </span>
                {manage && !row.changed && row.state === 'submitted' && (
                  <div className="ops-actions">
                    <ReasonAction
                      open={`Verify ${row.name}…`}
                      field="What did you check?"
                      submit="Verify this organisation"
                      variant="primary"
                      onSubmit={(reason) =>
                        verify(row, reason).then((said) => said.problem)
                      }
                    />
                    <GivingAskMore
                      organisationId={row.organisationId}
                      open={`Ask ${row.name} for more…`}
                      onDone={(detail) => askedMore(row, detail)}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {rows && more && (
        <Button
          variant="secondary"
          onClick={() => void showMore()}
          disabled={loadingMore}
          aria-busy={loadingMore}
        >
          Show more
        </Button>
      )}
      {moreFailed && (
        <Slip tone="error" title="Couldn’t load more" dense>
          {moreFailed}
        </Slip>
      )}
    </section>
  );
}
