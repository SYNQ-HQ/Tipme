'use client';
import { useCallback, useEffect, useState } from 'react';
import type { OpsCollectBankName } from '@tipme/contracts';
import { Badge, Button, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import {
  ActionOutcome,
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { ReasonAction } from '@/components/ops/reason-action';
import { LoadFailed } from '@/components/dashboard/load-failed';
import {
  BANK_NAME_OUTCOME_WORDS,
  BANK_NAME_SOURCE_WORDS,
} from '@/lib/collect-ops-words';
import { refusalWords } from '@/lib/ops-answers';
import { when } from '@/lib/ops-client';
import { opsAct, opsFetch } from '@/lib/ops-staff-api';

const PATH = '/v1/ops/collect/bank-names';
/** An organisation's rows are decided on Giving's own routes (reviews of a page keep theirs). */
const ORGANISATION_PATH = '/v1/ops/giving/bank-name-reviews';
/** So are a business's, on the businesses routes. */
const BUSINESS_PATH = '/v1/ops/businesses/bank-name-reviews';

/** What differs by who the bank belongs to: the route that decides it, and the words. */
const KINDS = {
  page: {
    path: PATH,
    badge: null,
    nameLabel: 'Legal name',
    missing: 'legal',
    told: 'They’re told to add one in their own name.',
  },
  organisation: {
    path: ORGANISATION_PATH,
    badge: 'Organisation',
    nameLabel: 'Registered name',
    missing: 'registered',
    told: 'The owner is told to add one in the registered name.',
  },
  business: {
    path: BUSINESS_PATH,
    badge: 'Business',
    nameLabel: 'Business name',
    missing: 'business',
    told: 'Each owner is told to add one in the business’s name.',
  },
} as const;

/** What the page says above the list after a decision: the decided row has left the list. */
type PageNote =
  { kind: 'outcome'; outcome: ActionOutcomeState } | { kind: 'stale' };

/**
 * The bank-name review queue (spec 2026-12-09 §3.3): the bank's account name beside the legal name,
 * the one place staff see both. A Giving organisation's bank waits here too, marked Organisation, with
 * its registered name, and a business's, marked Business, with the name it trades under. Approving lets
 * money leave, so a second person agrees; refusing only stops it, so one person does it. Each asks for
 * a reason and, through the fetch, a fresh code.
 */
export default function CollectBankNamesPage() {
  const [rows, setRows] = useState<OpsCollectBankName[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [notice, setNotice] = useState<PageNote | null>(null);
  // A review waiting for a second person stays in the list; its row says so instead of its buttons.
  const [waiting, setWaiting] = useState<Record<string, ActionOutcomeState>>(
    {},
  );
  const read = useCallback(() => opsFetch<OpsCollectBankName[]>(PATH), []);
  const show = useCallback((answer: Awaited<ReturnType<typeof read>>) => {
    setFailed(!answer.ok);
    if (answer.ok) setRows(answer.data);
  }, []);
  const load = useCallback(async () => show(await read()), [read, show]);
  useEffect(() => {
    void read().then(show);
  }, [read, show]);

  const decided = useCallback(
    async (row: OpsCollectBankName, outcome: ActionOutcomeState) => {
      if (outcome.kind === 'waiting')
        setWaiting((now) => ({ ...now, [row.reviewId]: outcome }));
      else setNotice({ kind: 'outcome', outcome });
      await load();
    },
    [load],
  );
  const stale = useCallback(async () => {
    setNotice({ kind: 'stale' });
    await load();
  }, [load]);

  return (
    <section className="dashboard-section ops-page-body">
      <h1>Bank names</h1>
      <p className="tm-hint">
        A bank account whose name doesn’t clearly match the person’s legal name
        (or an organisation’s registered name, or a business’s name) waits here,
        and their withdrawals are held. Approve it (a second person has to
        agree) or refuse it (the bank account is removed and they’re asked to
        add another). A business gives us only the name it trades under, so its
        bank account may be in its company’s or its owner’s name.
      </p>
      {notice?.kind === 'outcome' && <ActionOutcome outcome={notice.outcome} />}
      {notice?.kind === 'stale' && (
        <Slip dense tone="neutral" title="Not done">
          This review was already decided, or its bank account changed. Nothing
          changed; the list has been read again.
        </Slip>
      )}
      {failed && (
        <LoadFailed dense title="Couldn’t load the bank names" onRetry={load}>
          Your role may not include them, or the connection failed.
        </LoadFailed>
      )}
      {!rows && !failed && <Skeleton label="Loading bank names" />}
      {rows?.length === 0 && (
        <EmptyWell title="Nothing to decide">
          <p>No bank names waiting.</p>
        </EmptyWell>
      )}
      {rows && rows.length > 0 && (
        <ul className="ops-list" aria-label="Bank names waiting">
          {rows.map((row) => (
            <li
              key={row.reviewId}
              className="ops-row ops-bank-name"
              data-testid="bank-name-review"
            >
              <span className="ops-row__head">
                <Badge>{BANK_NAME_OUTCOME_WORDS[row.outcome]}</Badge>
                {KINDS[row.kind].badge && (
                  <Badge>{KINDS[row.kind].badge}</Badge>
                )}
                <strong>{subjectOf(row)}</strong>
                {row.withdrawalsHeld && (
                  <span className="tm-hint">Withdrawals held</span>
                )}
              </span>
              <dl className="ops-facts ops-bank-name__names">
                <div>
                  <dt>{KINDS[row.kind].nameLabel}</dt>
                  <dd>
                    {nameOnRecord(row) ?? (
                      <span className="tm-hint">Not on record</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Name at the bank</dt>
                  <dd>
                    {row.bankAccountName ?? (
                      <span className="tm-hint">Not given by the bank</span>
                    )}
                  </dd>
                </div>
              </dl>
              <span className="tm-hint">
                {`${row.bankName} ••${row.last4}`} ·{' '}
                {row.kind === 'page' &&
                  `${BANK_NAME_SOURCE_WORDS[row.source]} · `}
                opened {when(row.openedAt)}
              </span>
              {waiting[row.reviewId] ? (
                <ActionOutcome outcome={waiting[row.reviewId]!} />
              ) : (
                <Decide
                  row={row}
                  canApprove={nameOnRecord(row) !== null}
                  onDecided={decided}
                  onStale={stale}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The person's legal name, the organisation's registered name or the business's; null when none is on record. */
function nameOnRecord(row: OpsCollectBankName): string | null {
  if (row.kind === 'organisation') return row.registeredName;
  if (row.kind === 'business') return row.businessName;
  return row.legalName ? `${row.legalName.first} ${row.legalName.last}` : null;
}

/** Who a decision is about, in the words of its notices. */
const subjectOf = (row: OpsCollectBankName) => {
  if (row.kind === 'organisation') return row.organisationName;
  return row.kind === 'business' ? row.businessName : `@${row.handle}`;
};

/**
 * Approve or refuse, one form at a time: the other button steps aside while a reason is written, so
 * the two can't be confused.
 */
function Decide({
  row,
  canApprove,
  onDecided,
  onStale,
}: {
  row: OpsCollectBankName;
  /** No name on record: an approval could only fail, so only Refuse is offered. */
  canApprove: boolean;
  onDecided: (
    row: OpsCollectBankName,
    outcome: ActionOutcomeState,
  ) => Promise<void>;
  onStale: () => Promise<void>;
}) {
  const [asking, setAsking] = useState<'approve' | 'refuse' | null>(null);
  const send = async (
    decision: 'approve' | 'refuse',
    reason: string,
    done: string,
    meanwhile?: string,
  ): Promise<string | null> => {
    const base = KINDS[row.kind].path;
    const answer = await opsAct(`${base}/${row.reviewId}/${decision}`, {
      method: 'POST',
      body: { reason },
    });
    if (answer.kind === 'refused') {
      if (answer.code !== 'COLLECT_ACTION_REFUSED') return refusalWords(answer);
      await onStale();
      return null;
    }
    await onDecided(row, outcomeOf(answer, done, meanwhile));
    return null;
  };
  if (asking === 'approve')
    return (
      <ReasonAction
        startOpen
        open="Approve"
        field="What you checked (don’t type the names or the account number)"
        hint="Recorded in the audit log with your name and the time. Don’t write names or numbers here. Someone else who holds this permission then approves it."
        submit="Ask to approve"
        onCancel={() => setAsking(null)}
        onSubmit={(reason) =>
          send(
            'approve',
            reason,
            `The bank-name hold on ${subjectOf(row)} is lifted. Other holds and our payment partner’s own check still apply.`,
            'Their withdrawals stay held.',
          )
        }
      />
    );
  if (asking === 'refuse')
    return (
      <ReasonAction
        startOpen
        open="Refuse"
        field="Why refuse this bank account?"
        hint="Recorded in the audit log with your name and the time. Don’t write names or numbers here. The person isn’t shown it."
        submit="Refuse it"
        onCancel={() => setAsking(null)}
        onSubmit={(reason) =>
          send(
            'refuse',
            reason,
            `${subjectOf(row)}’s bank account is refused and removed. ${KINDS[row.kind].told}`,
          )
        }
      />
    );
  return (
    <div className="ops-actions">
      {canApprove && (
        <Button variant="secondary" onClick={() => setAsking('approve')}>
          Approve
        </Button>
      )}
      <Button variant="secondary" onClick={() => setAsking('refuse')}>
        Refuse
      </Button>
      {!canApprove && (
        <span className="tm-hint">
          {`No ${KINDS[row.kind].missing} name is on record, so this review can only be refused.`}
        </span>
      )}
    </div>
  );
}
