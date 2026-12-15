'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { Tape } from '@/components/dashboard-poster';
import { ActionOutcome } from '@/components/ops/action-outcome';
import { GivingAskMore } from '@/components/ops/giving-ask-more';
import {
  GiantCount,
  HoldPill,
  OpsCard,
  OpsTable,
  PosterHead,
  useSlam,
} from '@/components/ops/ops-poster-parts';
import { ReasonAction } from '@/components/ops/reason-action';
import {
  OPS_GIVING_QUEUE_FILTERS,
  OPS_GIVING_VERIFICATION_WORDS,
} from '@/lib/giving/ops-api';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import {
  givingQueueHi,
  givingQueueOpened,
  givingQueueRow,
  givingStatusTag,
  listCount,
  opsTagClass,
  verifyAskStale,
} from '@/lib/ops-poster';
import { FactRow, GivingLoadFailed, GivingPills } from '../giving-poster-parts';
import {
  useGivingQueue,
  type QueueFilter,
  type QueueRow,
} from './use-giving-queue';

// The admin Giving verifications in the poster style (plan 2026-12-14-ops-poster-giving). Not
// drawn in the reference: built as Approvals and Issues are (a table whose row opens a sheet, a
// serious decision held). Presentation only: the queue, Show more, Verify and Ask for more are
// today's (use-giving-queue.ts, GivingAskMore); Verify keeps today's Why and its second person.

/** Today's status words as the table's tag: a row is waiting until staff change it here. */
const statusTag = (row: QueueRow) =>
  givingStatusTag(row.changed?.status ?? 'pending');

export function PosterVerifications() {
  const root = useRef<HTMLDivElement>(null);
  const { fire, stamp } = useSlam(root);
  const access = useOpsAccess();
  const manage = can(access, 'giving.manage');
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
  const [openedId, setOpenedId] = useState<string | null>(null);
  // Verify asked for, once held (or Enter): the row as it was then.
  const [asking, setAsking] = useState<QueueRow | null>(null);
  const [sending, setSending] = useState(false);
  // Ask for more in flight (GivingAskMore's own send): the sheet stays until its answer is back.
  const [askingMore, setAskingMore] = useState(false);
  const busy = sending || askingMore;
  // The row stays open across re-reads (its sheet shows the latest) and closes once it is gone,
  // or once the list failed to read (nothing live against it), never mid-send.
  const opened = givingQueueOpened({ rows, openedId, failed, busy });
  const [refused, setRefused] = useState<string | null>(null);
  const [staleNote, setStaleNote] = useState<string | null>(null);
  // The row the last outcome was about: said in its sheet while that is open, else on the page.
  const [outcomeFor, setOutcomeFor] = useState<string | null>(null);
  // A re-read that changed the held row (or failed) closes the Why rather than act on a stale row;
  // a refusal it had is said, never lost.
  if (asking && !sending && verifyAskStale(asking, failed, rows)) {
    setAsking(null);
    if (refused !== null) {
      setStaleNote(refused);
      setRefused(null);
    }
  }
  if (openedId !== null && !opened && !busy) setOpenedId(null);
  const hi = givingQueueHi(filter);

  return (
    <div ref={root} className="dp ops-now ops-giving-poster">
      <PosterHead
        title="Verifications"
        chip="Verifications"
        hi={hi}
        big={
          <GiantCount
            value={failed ? '—' : listCount(rows?.length ?? null, more)}
            label={hi}
          />
        }
        say={{
          text: 'Organisations waiting to be verified, the longest wait first.',
          highlight: 'the longest wait first',
        }}
        sticker={{ kind: 'bell', tilt: -10 }}
      >
        {/* Today's words, kept whole: staff pages may name the partner. */}
        <p className="ops-since dp-rl">
          How organisations are verified isn’t settled yet: it may later happen
          through our payment partner, Bachs. Verify one here only once its
          details were sent and you’ve checked them, or ask it for more
          information.
        </p>
      </PosterHead>
      {stamp}
      <Tape
        items={(failed ? [] : (rows ?? [])).map((row) => ({
          id: row.verificationId,
          content: row.name,
        }))}
        tone="black"
        angle={-2.2}
      />
      <GivingPills />
      <div className="ops-fil dp-rv">
        <select
          className="ops-inp"
          aria-label="Show"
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
      {/* While a row's sheet is open, the outcome is said (and focused) inside it instead. */}
      {outcome && (!opened || outcomeFor !== opened.verificationId) && (
        <div className="ops-dps-page ops-outcome">
          <ActionOutcome outcome={outcome} />
        </div>
      )}
      {staleNote && !opened && <StaleNote words={staleNote} />}
      {/* A failed read shows only the error, never rows from before it. */}
      {failed && (
        <GivingLoadFailed title="Couldn’t load the queue">
          Check your connection and reload the page.
        </GivingLoadFailed>
      )}
      {!rows && !failed && (
        <p className="ops-mute" role="status">
          Loading the queue
        </p>
      )}
      {rows && !failed && (
        <OpsCard
          title={
            OPS_GIVING_QUEUE_FILTERS.find((option) => option.value === filter)
              ?.label ?? 'Verifications'
          }
          right={
            <span className="ops-mute">
              {listCount(rows.length, more)} showing
            </span>
          }
        >
          {rows.length === 0 ? (
            <p className="ops-mute">
              {filter === 'submitted'
                ? 'No organisation is waiting for staff.'
                : 'No organisation was asked for more and hasn’t answered.'}
            </p>
          ) : (
            <OpsTable
              label="Verifications"
              head={[
                'Organisation',
                'Address on TipMe',
                'Status',
                'Where it stands',
                'Sent',
              ]}
              rows={rows.map((row) => {
                const cells = givingQueueRow(row);
                const tag = statusTag(row);
                return {
                  key: row.verificationId,
                  cells: [
                    cells.name,
                    cells.address,
                    <span key="s" className={opsTagClass(tag)}>
                      {tag}
                    </span>,
                    OPS_GIVING_VERIFICATION_WORDS[
                      row.changed?.state ?? row.state
                    ],
                    cells.sent,
                  ],
                  onOpen: () => {
                    setStaleNote(null);
                    setOpenedId(row.verificationId);
                  },
                  openLabel: `${row.name}. Open`,
                };
              })}
            />
          )}
          {more && (
            <div className="ops-acts">
              <button
                type="button"
                className="dp-pill ops-pill-chip"
                onClick={() => void showMore()}
                disabled={loadingMore}
                aria-busy={loadingMore}
              >
                Show more
              </button>
            </div>
          )}
          {/* A failed Show more keeps the rows, with today's words under them. */}
          {moreFailed && (
            <p role="alert" className="ops-error">
              <strong>Couldn’t load more.</strong> {moreFailed}
            </p>
          )}
        </OpsCard>
      )}
      <PosterSheet
        open={opened !== null}
        onClose={() => {
          setOpenedId(null);
          setAsking(null);
          setRefused(null);
        }}
        title={opened?.name ?? 'Organisation'}
        testId="giving-verification-sheet"
        busy={busy}
      >
        {opened && (
          <div className="ops-dps-page">
            <p>
              <span className={opsTagClass(statusTag(opened))}>
                {statusTag(opened)}
              </span>
            </p>
            {outcome && outcomeFor === opened.verificationId && (
              <ActionOutcome outcome={outcome} />
            )}
            {staleNote && <StaleNote words={staleNote} />}
            <FactRow label="Address on TipMe">
              {givingQueueRow(opened).address}
            </FactRow>
            <FactRow label="Contact">{opened.contactEmailMasked}</FactRow>
            <FactRow label="Where it stands">
              {
                OPS_GIVING_VERIFICATION_WORDS[
                  opened.changed?.state ?? opened.state
                ]
              }
            </FactRow>
            <FactRow label="Sent">
              {opened.submittedAt ? when(opened.submittedAt) : null}
            </FactRow>
            <p>
              <Link href={`/ops/giving/organisations/${opened.organisationId}`}>
                Open the organisation
              </Link>
            </p>
            {manage &&
              !opened.changed &&
              opened.state === 'submitted' &&
              (asking === null ? (
                <div className="ops-acts">
                  <HoldPill
                    label="Hold to verify"
                    name={`Hold to verify ${opened.name}`}
                    onDone={() => {
                      // Nothing new while a request is in flight: its answer is said first.
                      if (busy) return;
                      setStaleNote(null);
                      setRefused(null);
                      setAsking(opened);
                    }}
                  />
                  <GivingAskMore
                    organisationId={opened.organisationId}
                    open={`Ask ${opened.name} for more…`}
                    onBusy={setAskingMore}
                    onDone={(detail) => {
                      setOutcomeFor(opened.verificationId);
                      askedMore(opened, detail);
                    }}
                  />
                </div>
              ) : (
                <div className="ops-confirm">
                  <p>
                    Check its registered name and number and a contact first.
                    Once verified, its giving page takes gifts and shows
                    “Verified”. Its web address can’t change after that, because
                    printed codes are never reprinted.
                  </p>
                  <ReasonAction
                    startOpen
                    holdMidSend
                    open={`Verify ${asking.name}…`}
                    field="What did you check?"
                    submit="Verify this organisation"
                    variant="primary"
                    onCancel={() => {
                      setAsking(null);
                      setRefused(null);
                    }}
                    onSubmit={async (reason) => {
                      setSending(true);
                      setOutcomeFor(asking.verificationId);
                      let said: Awaited<ReturnType<typeof verify>> = {
                        problem: null,
                        outcome: null,
                      };
                      try {
                        said = await verify(asking, reason);
                      } finally {
                        setRefused(said.problem);
                        setSending(false);
                      }
                      if (said.problem) return said.problem;
                      setAsking(null);
                      if (said.outcome)
                        fire(
                          said.outcome.kind === 'waiting'
                            ? 'SENT FOR APPROVAL'
                            : 'VERIFIED',
                        );
                      return null;
                    }}
                  />
                </div>
              ))}
          </div>
        )}
      </PosterSheet>
    </div>
  );
}

/** A confirm a re-read closed said what its request was refused with; focused where it shows. */
function StaleNote({ words }: { words: string }) {
  const here = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    // After the frame: the sheet closing in the same commit hands focus back to its opener.
    const frame = requestAnimationFrame(() => here.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [words]);
  return (
    <p
      role="alert"
      tabIndex={-1}
      className="ops-error"
      data-testid="giving-stale"
      ref={here}
    >
      <strong>Not done.</strong> {words} The list was read again, so check the
      organisation before you try again.
    </p>
  );
}
