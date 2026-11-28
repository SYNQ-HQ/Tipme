'use client';
import Link from 'next/link';
import { useCallback, useEffect, useId, useState } from 'react';
import type { OpsGivingOrganisationRow } from '@tipme/contracts';
import { Badge, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import {
  ActionOutcome,
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { ReasonAction } from '@/components/ops/reason-action';
import { givingRefusal } from '@/lib/giving/ops-refusal';
import {
  changeOrganisation,
  listOrganisations,
  OPS_GIVING_STATUS_WORDS,
  OPS_GIVING_VERIFICATION_WORDS,
} from '@/lib/giving/ops-api';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { outcomeIsUnknown } from '@/lib/ops-answers';

/** Sent and waiting on staff first, oldest first; then the rest, newest first (the list's order). */
const byWaiting = (rows: OpsGivingOrganisationRow[]) =>
  [...rows].sort((a, b) => {
    if (a.submittedAt && b.submittedAt)
      return a.submittedAt.localeCompare(b.submittedAt);
    if (a.submittedAt) return -1;
    if (b.submittedAt) return 1;
    return 0;
  });

/**
 * Organisations waiting to be verified (Task 16, ruling G-R41). Neutral about how verification
 * happens: O1 is open, and organisations may later verify through the payment partner. Verifying is
 * Task 5's serious action (`giving.manage`): it waits for a second person, or a lone admin acts
 * alone. TODO(O1): the documents column and opening a document come with the O1 amendment.
 */
export default function GivingVerificationsPage() {
  const id = useId();
  const access = useOpsAccess();
  const [rows, setRows] = useState<OpsGivingOrganisationRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);

  const show = useCallback(
    (result: Awaited<ReturnType<typeof listOrganisations>>) => {
      setFailed(!result.ok);
      if (result.ok) setRows(byWaiting(result.data));
    },
    [],
  );
  const load = async () => show(await listOrganisations({ status: 'pending' }));
  useEffect(() => {
    let current = true;
    void listOrganisations({ status: 'pending' }).then((result) => {
      if (current) show(result);
    });
    return () => {
      current = false;
    };
  }, [show]);

  const manage = can(access, 'giving.manage');
  const verify = async (row: OpsGivingOrganisationRow, reason: string) => {
    const answer = await changeOrganisation(row.id, 'verify', reason);
    if (answer.kind === 'refused') {
      if (outcomeIsUnknown(answer)) await load();
      return givingRefusal(answer, 'verify it');
    }
    if (answer.kind === 'done') {
      const { status } = answer.data;
      // Kept in view, now verified, so staff see what they did.
      setRows((list) =>
        (list ?? []).map((r) => (r.id === row.id ? { ...r, status } : r)),
      );
    }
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
        Organisations waiting to be verified. How organisations are verified
        isn’t settled yet: it may later happen through our payment partner,
        Bachs. Verify one here only once its details were sent and you’ve
        checked them.
      </p>
      {outcome && <ActionOutcome outcome={outcome} />}
      {failed && (
        <Slip tone="error" title="Couldn’t load the organisations" dense>
          Check your connection and reload the page.
        </Slip>
      )}
      {!rows && !failed && <Skeleton label="Loading organisations" />}
      {rows?.length === 0 && (
        <EmptyWell title="Nobody is waiting">
          No organisation is waiting to be verified.
        </EmptyWell>
      )}
      {rows && rows.length > 0 && (
        <ul className="ops-list" data-testid="ops-giving-verifications">
          {rows.map((row) => (
            <li key={row.id} className="ops-row">
              <span className="ops-row__head">
                <Link href={`/ops/giving/organisations/${row.id}`}>
                  <strong>{row.name}</strong>
                </Link>
                <Badge className={`ops-giving-status--${row.status}`}>
                  {OPS_GIVING_STATUS_WORDS[row.status]}
                </Badge>
              </span>
              <span>
                /give/{row.slug} · {row.contactEmailMasked}
              </span>
              <span className="tm-hint">
                {OPS_GIVING_VERIFICATION_WORDS[row.verification]}
                {row.submittedAt ? ` · sent ${when(row.submittedAt)}` : ''} ·
                registered {when(row.createdAt)}
              </span>
              {manage &&
                row.status === 'pending' &&
                row.verification === 'submitted' && (
                  <ReasonAction
                    open={`Verify ${row.name}…`}
                    field="What did you check?"
                    submit="Verify this organisation"
                    variant="primary"
                    onSubmit={(reason) => verify(row, reason)}
                  />
                )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
