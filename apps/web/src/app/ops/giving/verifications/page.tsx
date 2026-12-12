'use client';
import Link from 'next/link';
import { useCallback, useEffect, useId, useState } from 'react';
import {
  OPS_GIVING_QUEUE_PAGE,
  type GivingOrganisationStatus,
  type GivingVerificationState,
  type OpsGivingQueueRow,
} from '@tipme/contracts';
import { Badge, Button, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import {
  ActionOutcome,
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { GivingAskMore } from '@/components/ops/giving-ask-more';
import { ReasonAction } from '@/components/ops/reason-action';
import { givingRefusal } from '@/lib/giving/ops-refusal';
import {
  changeOrganisation,
  loadQueue,
  OPS_GIVING_QUEUE_FILTERS,
  OPS_GIVING_STATUS_WORDS,
  OPS_GIVING_VERIFICATION_WORDS,
} from '@/lib/giving/ops-api';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { outcomeIsUnknown, refusalWords } from '@/lib/ops-answers';

type Filter = 'submitted' | 'more_needed';
/** A queue row, and what staff changed on it here (kept in view so they see what they did). */
type Row = OpsGivingQueueRow & {
  changed?: {
    status: GivingOrganisationStatus;
    state: GivingVerificationState;
  };
};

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
  const id = useId();
  const access = useOpsAccess();
  const [filter, setFilter] = useState<Filter>('submitted');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState('');
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);

  const first = useCallback(async (state: Filter) => {
    const result = await loadQueue(state);
    setFailed(!result.ok);
    if (result.ok) {
      setRows(result.data);
      setMore(result.data.length === OPS_GIVING_QUEUE_PAGE);
    }
    return result.ok;
  }, []);
  useEffect(() => {
    let current = true;
    void loadQueue(filter).then((result) => {
      if (!current) return;
      setFailed(!result.ok);
      if (result.ok) {
        setRows(result.data);
        setMore(result.data.length === OPS_GIVING_QUEUE_PAGE);
      }
    });
    return () => {
      current = false;
    };
  }, [filter]);

  const showMore = async () => {
    const last = rows?.at(-1);
    if (!last) return;
    setLoadingMore(true);
    setMoreFailed('');
    const result = await loadQueue(filter, last.verificationId);
    setLoadingMore(false);
    if (!result.ok) return setMoreFailed(refusalWords(result));
    setRows((list) => [...(list ?? []), ...result.data]);
    setMore(result.data.length === OPS_GIVING_QUEUE_PAGE);
  };

  const mark = (organisationId: string, changed: Row['changed']) =>
    setRows((list) =>
      (list ?? []).map((r) =>
        r.organisationId === organisationId ? { ...r, changed } : r,
      ),
    );

  const manage = can(access, 'giving.manage');
  const verify = async (row: Row, reason: string) => {
    const answer = await changeOrganisation(
      row.organisationId,
      'verify',
      reason,
    );
    if (answer.kind === 'refused') {
      if (outcomeIsUnknown(answer)) await first(filter);
      return givingRefusal(answer, 'verify it');
    }
    if (answer.kind === 'done')
      mark(row.organisationId, {
        status: answer.data.status,
        state: answer.data.verification?.state ?? 'approved',
      });
    setOutcome(
      outcomeOf(
        answer,
        `${row.name} is verified. Its owner was emailed.`,
        'Its giving page stays closed to gifts until then.',
      ),
    );
    return null;
  };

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
            onChange={(event) => {
              // The other list loads afresh: no rows from this one meanwhile.
              setRows(null);
              setOutcome(null);
              setFilter(event.target.value as Filter);
            }}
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
                      onSubmit={(reason) => verify(row, reason)}
                    />
                    <GivingAskMore
                      organisationId={row.organisationId}
                      open={`Ask ${row.name} for more…`}
                      onDone={(detail) => {
                        mark(row.organisationId, {
                          status: detail.status,
                          state: detail.verification?.state ?? 'more_needed',
                        });
                        setOutcome({
                          kind: 'done',
                          actedAlone: false,
                          text: `${row.name} was asked for more information. Its owner was emailed your note.`,
                        });
                      }}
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
