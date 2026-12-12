'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type {
  OpsGivingContact,
  OpsGivingOrganisationDetail,
} from '@tipme/contracts';
import {
  GIVING_COPY,
  OPS_GIVING_DETAILS_COPY as DETAILS,
} from '@tipme/contracts/copy';
import { Badge, Card, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import { OrgMoneyPanel } from './org-money-panel';
import { DocumentPreview } from '@/components/giving/document-preview';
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
  openOrganisationDocument,
  OPS_GIVING_STATUS_WORDS,
  OPS_GIVING_VERIFICATION_WORDS,
  revealOrganisationDetails,
} from '@/lib/giving/ops-api';
import { useWebOrigin } from '@/lib/business/codes-api';
import {
  documentsToShow,
  previewBlob,
  revealDetails,
} from '@/lib/giving/document-preview';
import { documentSize } from '@/lib/giving/get-ready';
import { givingRefusal } from '@/lib/giving/ops-refusal';
import { dateOf } from '@/lib/lagos-time';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { outcomeIsUnknown } from '@/lib/ops-answers';
import type { FileResult } from '@/lib/session-client';

import { OrgRoutePanel } from './org-route-panel';

type FactRow = [string, React.ReactNode];

/** A revealed document's preview: loading until its open answers. */
type Preview = { state: 'loading' | 'ready' | 'failed'; blob: Blob | null };
const LOADING: Preview = { state: 'loading', blob: null };
const FAILED: Preview = { state: 'failed', blob: null };
const KIND_WORDS = GIVING_COPY.setup.verification.documentKinds;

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
  account_not_ready:
    'Its partner account or bank isn’t ready for this route yet',
} as const;

/**
 * One Giving organisation for staff (Task 16, spec §6.7): masked facts, a reveal with a reason,
 * where its verification stands, its branches and admins, and Task 5's changes (verify, pause,
 * restore), each with a reason and audited. Follows `/ops/businesses/[businessId]`. Reveal details
 * (spec 2026-12-10) shows, for one reason and one fresh code, the full contact, the contact person,
 * the note on authority and each document as a preview; every document opened is its own audit.
 */
export default function OpsGivingOrganisationPage() {
  const { organisationId } = useParams<{ organisationId: string }>();
  const access = useOpsAccess();
  // This copy of TipMe's host (staging staff see staging's), never production's written in.
  const webHost = useWebOrigin().replace(/^https?:\/\//, '');
  const [org, setOrg] = useState<OpsGivingOrganisationDetail | null>(null);
  const [missing, setMissing] = useState<'not_found' | 'failed' | null>(null);
  const [contact, setContact] = useState<OpsGivingContact | null>(null);
  // The reveal's reason, kept so Try again re-opens a document with it (a new audit entry).
  const [reason, setReason] = useState('');
  const [previews, setPreviews] = useState<Record<string, Preview>>({});
  // True while Reveal details opens documents. A document it never opened (one that arrived with a
  // reload) then shows as failed, with Try again, not as loading for good.
  const [revealing, setRevealing] = useState(false);
  const revealed = useRef<HTMLDivElement>(null);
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

  // Reveal details takes its own button away: keyboard and screen-reader users land on what it showed.
  const shownContact = contact !== null;
  useEffect(() => {
    if (shownContact) revealed.current?.focus();
  }, [shownContact]);

  const shownDocuments = documentsToShow(org?.verification?.documents ?? []);
  const showDocument = (documentId: string, result: FileResult) => {
    const listed = shownDocuments.find(
      ({ document }) => document.id === documentId,
    );
    const blob = listed
      ? previewBlob(result, listed.document.contentType)
      : null;
    setPreviews((now) => ({
      ...now,
      [documentId]: blob ? { state: 'ready', blob } : FAILED,
    }));
  };
  const reveal = async (given: string) => {
    setRevealing(true);
    const result = await revealDetails(
      {
        // The contact shows as soon as it is in; the documents fill in one after another.
        reveal: async (why) => {
          const answer = await revealOrganisationDetails(organisationId, why);
          if (answer.ok) {
            setReason(why);
            setPreviews({});
            setContact(answer.data);
          }
          return answer;
        },
        open: (documentId, why) =>
          openOrganisationDocument(organisationId, documentId, why),
      },
      shownDocuments.map(({ document }) => document),
      given,
      showDocument,
    ).finally(() => setRevealing(false));
    return result.ok ? null : givingRefusal(result, 'see it');
  };
  const retry = async (documentId: string) => {
    setPreviews((now) => ({ ...now, [documentId]: LOADING }));
    showDocument(
      documentId,
      await openOrganisationDocument(organisationId, documentId, reason),
    );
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

      <OrgRoutePanel organisationId={organisationId} />

      <Section title="Contact">
        {contact ? (
          <div ref={revealed} tabIndex={-1} className="ops-revealed">
            <Facts
              rows={[
                ['Name', contact.contactName],
                ['Email', contact.contactEmail],
                ['Phone', contact.contactPhone ?? null],
              ]}
            />
            <p className="tm-hint">{DETAILS.shown}</p>
          </div>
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
                open={DETAILS.reveal}
                field={DETAILS.field}
                submit={DETAILS.submit}
                hint={DETAILS.hint}
                onSubmit={reveal}
              />
            ) : (
              <p className="tm-hint">{DETAILS.needsPermission}</p>
            )}
          </>
        )}
      </Section>

      <Section title="Verification">
        {/* TODO(O1): how verification happens decides what staff check here. Documents show
            only after Reveal details: a person's details, behind private.view (spec 2026-12-10). */}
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
            ...(contact
              ? ([
                  [DETAILS.contactPerson, contact.contactPerson],
                  [DETAILS.authorityNote, contact.authorityNote],
                ] as FactRow[])
              : []),
          ]}
        />
        {contact ? (
          <>
            <h3>{DETAILS.documents}</h3>
            {shownDocuments.length === 0 ? (
              <p className="tm-hint">{DETAILS.noDocuments}</p>
            ) : (
              <div className="doc-previews">
                {shownDocuments.map(({ kind, document }) => {
                  const preview =
                    previews[document.id] ?? (revealing ? LOADING : FAILED);
                  return (
                    <DocumentPreview
                      key={document.id}
                      kindWords={KIND_WORDS[kind]}
                      contentType={document.contentType}
                      blob={preview.blob}
                      state={preview.state}
                      caption={GIVING_COPY.setup.verification.captionSaved(
                        KIND_WORDS[kind],
                        documentSize(document.sizeBytes),
                        dateOf(document.uploadedAt),
                      )}
                      onRetry={() => void retry(document.id)}
                    />
                  );
                })}
              </div>
            )}
          </>
        ) : (
          <p className="tm-hint">{DETAILS.verificationHidden}</p>
        )}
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
      <OrgMoneyPanel organisationId={organisationId} />
    </section>
  );
}
