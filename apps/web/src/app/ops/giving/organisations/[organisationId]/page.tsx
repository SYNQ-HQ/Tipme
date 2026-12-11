'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useId, useState } from 'react';
import type {
  OpsGivingContact,
  OpsGivingOrganisationDetail,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Badge, Card, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import {
  ActionOutcome,
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { GivingAskMore } from '@/components/ops/giving-ask-more';
import { ReasonAction } from '@/components/ops/reason-action';
import {
  changeOrganisation,
  loadOrganisation,
  OPS_GIVING_STATUS_WORDS,
  OPS_GIVING_VERIFICATION_WORDS,
  revealOrganisationContact,
} from '@/lib/giving/ops-api';
import { useWebOrigin } from '@/lib/business/codes-api';
import { givingRefusal } from '@/lib/giving/ops-refusal';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { outcomeIsUnknown } from '@/lib/ops-answers';

type FactRow = [string, React.ReactNode];

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <Card className="settings-section ops-section">
      <section aria-labelledby={id}>
        <h2 id={id}>{title}</h2>
        {children}
      </section>
    </Card>
  );
}

function Facts({ rows }: { rows: FactRow[] }) {
  return (
    <dl className="ops-facts">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Why this copy isn't taking an organisation's gifts, in staff words. */
const NOT_TAKING_WORDS = {
  not_verified: 'Not verified',
  collect_off: 'The giving_collect switch is off',
  route_unavailable: 'This copy can’t collect gifts on this route yet',
} as const;

/**
 * One Giving organisation for staff (Task 16, spec §6.7): masked facts, a reveal with a reason,
 * where its verification stands, its branches and admins, and Task 5's changes (verify, pause,
 * restore), each with a reason and audited. Follows `/ops/businesses/[businessId]`.
 */
export default function OpsGivingOrganisationPage() {
  const { organisationId } = useParams<{ organisationId: string }>();
  const access = useOpsAccess();
  // This copy of TipMe's host (staging staff see staging's), never production's written in.
  const webHost = useWebOrigin().replace(/^https?:\/\//, '');
  const [org, setOrg] = useState<OpsGivingOrganisationDetail | null>(null);
  const [missing, setMissing] = useState<'not_found' | 'failed' | null>(null);
  const [contact, setContact] = useState<OpsGivingContact | null>(null);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);

  const show = useCallback(
    (result: Awaited<ReturnType<typeof loadOrganisation>>) => {
      if (result.ok) {
        setOrg(result.data);
        setMissing(null);
      } else setMissing(result.status === 404 ? 'not_found' : 'failed');
    },
    [],
  );
  const load = async () => show(await loadOrganisation(organisationId));
  useEffect(() => {
    let current = true;
    void loadOrganisation(organisationId).then((result) => {
      if (current) show(result);
    });
    return () => {
      current = false;
    };
  }, [organisationId, show]);

  const change = async (
    action: 'verify' | 'suspend' | 'restore',
    reason: string,
    done: string,
    verb: string,
  ) => {
    const answer = await changeOrganisation(organisationId, action, reason);
    if (answer.kind === 'refused') {
      if (outcomeIsUnknown(answer)) await load();
      return givingRefusal(answer, verb);
    }
    if (answer.kind === 'done') setOrg(answer.data);
    setOutcome(
      outcomeOf(
        answer,
        done,
        action === 'verify'
          ? 'Its giving page stays closed to gifts until then.'
          : undefined,
      ),
    );
    return null;
  };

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

  const manage = can(access, 'giving.manage');
  const verification = org.verification;
  const sent = verification?.state === 'submitted';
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

      <Section title="Details">
        <Facts
          rows={[
            ['Type', GIVING_COPY.setup.types[org.type]],
            ['Plan', org.plan === 'pro' ? 'Giving Pro' : 'Free'],
            [
              'Gift route',
              org.route === 'collect' ? 'You collect' : 'Account collects',
            ],
            [
              'Taking gifts',
              org.takingGifts
                ? 'Yes'
                : `No: ${NOT_TAKING_WORDS[org.notTakingReason ?? 'route_unavailable']}`,
            ],
            ['Registered', when(org.createdAt)],
            ['Verified', org.verifiedAt ? when(org.verifiedAt) : 'Not yet'],
            ...(org.suspendedReason
              ? ([['Pause reason', org.suspendedReason]] as FactRow[])
              : []),
          ]}
        />
      </Section>

      <Section title="Contact">
        {contact ? (
          <>
            <Facts
              rows={[
                ['Name', contact.contactName],
                ['Email', contact.contactEmail],
                ['Phone', contact.contactPhone ?? null],
                ['Contact person', contact.contactPerson],
              ]}
            />
            <p className="tm-hint">
              Shown because you gave a reason. It is in the audit log.
            </p>
          </>
        ) : (
          <>
            <Facts
              rows={[
                ['Email', org.contactEmailMasked],
                [
                  'Phone',
                  org.contactPhoneLast4
                    ? `Ending ${org.contactPhoneLast4}`
                    : null,
                ],
              ]}
            />
            {can(access, 'private.view') ? (
              <ReasonAction
                open="Reveal contact"
                field="Why do you need the full contact?"
                submit="Reveal"
                onSubmit={async (reason) => {
                  const result = await revealOrganisationContact(
                    organisationId,
                    reason,
                  );
                  if (!result.ok) return givingRefusal(result, 'see it');
                  setContact(result.data);
                  return null;
                }}
              />
            ) : (
              <p className="tm-hint">
                Hidden. Revealing it needs the private details permission.
              </p>
            )}
          </>
        )}
      </Section>

      <Section title="Verification">
        {/* TODO(O1): how verification happens decides what staff check here, and whether
            documents are listed and opened (ruling G-R41: no document review for now). */}
        <Facts
          rows={[
            [
              'Where it stands',
              OPS_GIVING_VERIFICATION_WORDS[
                verification?.state ?? 'not_started'
              ],
            ],
            ['Registered name', verification?.registeredName ?? null],
            ['Registration number', verification?.registrationNumber ?? null],
            [
              'Sent',
              verification?.submittedAt ? when(verification.submittedAt) : null,
            ],
            ...(verification?.staffNote
              ? ([['Asked for', verification.staffNote]] as FactRow[])
              : []),
          ]}
        />
      </Section>

      <Section title="Branches">
        {org.branches.length === 0 ? (
          <p className="tm-hint">No branches.</p>
        ) : (
          <ul className="ops-list" aria-label="Branches">
            {org.branches.map((branch) => (
              <li key={branch.id} className="ops-row">
                <span className="ops-row__head">
                  <strong>{branch.name}</strong>
                  {branch.closed && <Badge>Closed</Badge>}
                </span>
                <span>
                  {branch.city} · /give/{org.slug}/{branch.slug}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Admins">
        <ul className="ops-list" aria-label="Admins">
          {org.admins.map((admin) => (
            <li key={admin.adminId} className="ops-row">
              <strong>{GIVING_COPY.setup.roles[admin.role]}</strong>
              <span>{admin.userHint}</span>
            </li>
          ))}
        </ul>
      </Section>

      {manage && org.status === 'pending' && (
        <Section title="Verify">
          {sent ? (
            <>
              <p>
                Check its registered name and number and a contact first. Once
                verified, its giving page takes gifts and shows “Verified”. Its
                web address can’t change after that, because printed codes are
                never reprinted.
              </p>
              <ReasonAction
                open="Verify…"
                field="What did you check?"
                submit="Verify this organisation"
                variant="primary"
                onSubmit={(reason) =>
                  change(
                    'verify',
                    reason,
                    `${org.name} is verified. Its owner was emailed.`,
                    'verify it',
                  )
                }
              />
              <p>
                If something is missing or doesn’t match, ask the organisation
                for more information instead. It can change its details and send
                them again.
              </p>
              <GivingAskMore
                organisationId={org.id}
                onDone={(detail) => {
                  setOrg(detail);
                  setOutcome({
                    kind: 'done',
                    actedAlone: false,
                    text: `${org.name} was asked for more information. Its owner was emailed your note.`,
                  });
                }}
              />
            </>
          ) : verification?.state === 'more_needed' ? (
            <p className="tm-hint">
              Waiting on the organisation: it was asked for more information and
              hasn’t sent its details again yet.
            </p>
          ) : (
            <p className="tm-hint">
              Nothing to verify yet: its details haven’t been sent.
            </p>
          )}
        </Section>
      )}
      {manage && org.status === 'verified' && (
        <Section title="Pause">
          <p>
            Pausing stops its giving page taking gifts at once. Its admins and
            categories can’t change while it is paused.
          </p>
          <ReasonAction
            open="Pause this organisation…"
            field="Why pause it?"
            submit="Pause this organisation"
            onSubmit={(reason) =>
              change('suspend', reason, `${org.name} is paused.`, 'pause it')
            }
          />
        </Section>
      )}
      {manage && org.status === 'suspended' && (
        <Section title="Restore">
          <p>Restoring lets its giving page take gifts again.</p>
          <ReasonAction
            open="Restore this organisation…"
            field="Why restore it?"
            submit="Restore this organisation"
            onSubmit={(reason) =>
              change('restore', reason, `${org.name} is back.`, 'restore it')
            }
          />
        </Section>
      )}
    </section>
  );
}
