'use client';
import Link from 'next/link';
import { useCallback, useEffect, useId, useState } from 'react';
import type {
  ManagerRole,
  OpsBusinessContact,
  OpsBusinessDetail,
} from '@tipme/contracts';
import { Badge, Card, EmptyWell, Skeleton, Slip } from '@tipme/ui';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import {
  ActionOutcome,
  outcomeOf,
  type ActionOutcomeState,
} from '@/components/ops/action-outcome';
import { AccountFeeWaivers } from '@/components/ops/account-fee-waivers';
import { BusinessDailyLimit } from '@/components/ops/business-daily-limit';
import {
  BusinessNewName,
  type NameDecision,
} from '@/components/ops/business-new-name';
import { ReasonAction } from '@/components/ops/reason-action';
import {
  changeBusiness,
  decideBusinessName,
  loadBusiness,
  OPS_BUSINESS_STATUS_WORDS,
  removeBusinessOwner,
  revealContact,
  setBusinessDailyLimit,
} from '@/lib/business/ops-api';
import { usePrivateLogo } from '@/lib/business/logo';
import { can, useOpsAccess, when } from '@/lib/ops-client';
import { outcomeIsUnknown, refusalWords } from '@/lib/ops-answers';
import { HoldPill } from '@/components/ops/ops-poster-parts';
import { PosterHidden } from '@/components/ops/poster-hidden';
import { opsTagClass } from '@/lib/ops-poster';

const ROLE_WORDS: Record<ManagerRole, string> = {
  owner: 'Owner',
  location_manager: 'Location manager',
};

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

function Facts({ rows }: { rows: [string, React.ReactNode][] }) {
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

/** Why a change didn't go through, in staff words. */
const refusal = (
  answer: { status: number; code: string; message?: string },
  verb = 'verify it',
) =>
  answer.code === 'VALIDATION_FAILED'
    ? 'Nothing changed. It may have changed since you opened it: reload and check its status.'
    : answer.code === 'BUSINESS_NOT_VERIFIED'
      ? 'Nothing changed. This business isn’t verified yet, so it has no pages to pause.'
      : answer.code === 'APPROVAL_SUBJECT'
        ? `Nothing changed. You, or an account sharing your email, manage this business, so you can’t ${verb}. Another staff member must.`
        : answer.code === 'BUSINESS_LAST_OWNER'
          ? 'Nothing changed. This is the business’s only owner, and a business always keeps one.'
          : refusalWords(answer);

/** The poster sheet's status tag (reference obiz): today's filter words. */
const STATUS_TAG: Record<OpsBusinessDetail['status'], string> = {
  pending: 'Waiting',
  verified: 'Verified',
  suspended: 'Paused',
};

/**
 * One business for staff (PR B2): masked facts, a reveal with a reason, its locations and managers,
 * who pays its withdrawal fee, and the three changes. Verifying is a serious action and may wait for a second person.
 * Its own page (/ops/businesses/[businessId]) and the poster list's sheet (plan
 * 2026-12-14-ops-poster-people) both draw this: the same reads and changes. In the sheet (`sheet`),
 * the sheet's title names the business, the contact shows hidden with "Reveal…", Verify is held
 * (0.9 s, or Enter) before its Why, and every outcome is told to `onOutcome`.
 */
export function BusinessDetail({
  businessId,
  sheet = false,
  onOutcome,
}: {
  businessId: string;
  sheet?: boolean;
  onOutcome?: (outcome: ActionOutcomeState) => void;
}) {
  const access = useOpsAccess();
  const [business, setBusiness] = useState<OpsBusinessDetail | null>(null);
  const [missing, setMissing] = useState<'not_found' | 'failed' | null>(null);
  const [contact, setContact] = useState<OpsBusinessContact | null>(null);
  const [outcome, setOutcome] = useState<ActionOutcomeState | null>(null);
  // Staff see the owners' logo whatever the status: what the public pages show once verified.
  const logo = usePrivateLogo(
    `/v1/ops/businesses/${encodeURIComponent(businessId)}/logo`,
    business?.hasLogo ? business.id : null,
  );

  const show = useCallback(
    (result: Awaited<ReturnType<typeof loadBusiness>>) => {
      if (result.ok) {
        setBusiness(result.data);
        setMissing(null);
      } else setMissing(result.status === 404 ? 'not_found' : 'failed');
    },
    [],
  );
  const load = async () => show(await loadBusiness(businessId));
  useEffect(() => {
    let current = true;
    void loadBusiness(businessId).then((result) => {
      if (current) show(result);
    });
    return () => {
      current = false;
    };
  }, [businessId, show]);

  const change = async (
    action: 'verify' | 'suspend' | 'restore',
    reason: string,
    done: string,
  ) => {
    const answer = await changeBusiness(businessId, action, reason);
    if (answer.kind === 'refused') {
      if (outcomeIsUnknown(answer)) await load();
      return refusal(answer);
    }
    if (answer.kind === 'done') setBusiness(answer.data);
    const next = outcomeOf(
      answer,
      done,
      action === 'verify' ? 'Its codes stay off until then.' : undefined,
    );
    setOutcome(next);
    onOutcome?.(next);
    return null;
  };

  if (missing === 'not_found')
    return (
      <section className="dashboard-section ops-page-body">
        {!sheet && (
          <p>
            <Link href="/ops/businesses">← All businesses</Link>
          </p>
        )}
        <EmptyWell title="No such business">
          It may have been typed wrong. Find it from the list.
        </EmptyWell>
      </section>
    );
  if (missing === 'failed')
    return (
      <section className="dashboard-section ops-page-body">
        <Slip tone="error" title="Couldn’t load this business" dense>
          Check your connection and reload the page.
        </Slip>
      </section>
    );
  if (!business) return <Skeleton label="Loading the business" />;

  const manage = can(access, 'businesses.manage');
  const owners = business.managers.filter((m) => m.role === 'owner').length;
  const removeOwner = async (managerId: string, reason: string) => {
    const answer = await removeBusinessOwner(businessId, managerId, reason);
    if (answer.kind === 'refused') {
      if (outcomeIsUnknown(answer)) await load();
      return refusal(answer, 'remove its owners');
    }
    if (answer.kind === 'done') setBusiness(answer.data);
    const next = outcomeOf(
      answer,
      'The owner was removed. Every owner was emailed.',
      'They stay an owner until then.',
    );
    setOutcome(next);
    onOutcome?.(next);
    return null;
  };
  const changeLimit = async (
    dailyLimitMinor: string | null,
    reason: string,
  ) => {
    const answer = await setBusinessDailyLimit(
      businessId,
      dailyLimitMinor,
      reason,
    );
    if (answer.kind === 'refused') {
      if (outcomeIsUnknown(answer)) await load();
      return refusal(answer, 'change its limit');
    }
    if (answer.kind === 'done') setBusiness(answer.data);
    const next = outcomeOf(
      answer,
      `${business.name}’s daily withdrawal limit is changed.`,
      'The limit stays as it is until then.',
    );
    setOutcome(next);
    onOutcome?.(next);
    return null;
  };
  const decideName = async (decision: NameDecision, reason: string) => {
    const { name, nameChange } = business;
    if (!nameChange) return null;
    const answer = await decideBusinessName(
      businessId,
      nameChange.id,
      decision,
      reason,
    );
    if (answer.kind === 'refused') {
      if (outcomeIsUnknown(answer)) await load();
      return refusal(answer, 'decide its name');
    }
    if (answer.kind === 'done') setBusiness(answer.data);
    const next = outcomeOf(
      answer,
      decision.approve
        ? `It is now called ${nameChange.name}. Its owners were told.`
        : `It is still called ${name}. Its owners were told why.`,
      `Customers see ${name} until then.`,
    );
    setOutcome(next);
    onOutcome?.(next);
    return null;
  };
  const revealWith = async (reason: string) => {
    const result = await revealContact(businessId, reason);
    if (!result.ok) return refusal(result);
    setContact(result.data);
    return null;
  };
  if (sheet)
    return (
      <SheetView
        business={business}
        logo={logo}
        contact={contact}
        outcome={outcome}
        manage={manage}
        mayReveal={can(access, 'private.view')}
        mayWaive={can(access, 'fees.manage')}
        owners={owners}
        onReveal={revealWith}
        onChange={change}
        onRemoveOwner={removeOwner}
        onChangeLimit={changeLimit}
        onDecideName={decideName}
      />
    );
  return (
    <section
      className="dashboard-section ops-page-body"
      aria-labelledby="business-title"
    >
      <p>
        <Link href="/ops/businesses">← All businesses</Link>
      </p>
      <div className="business-page__brand">
        <BusinessLogoTile
          name={business.name}
          src={logo}
          className="business-page__logo"
        />
        <h1 id="business-title">{business.name}</h1>
      </div>
      <p>
        <Badge className={`ops-business-status--${business.status}`}>
          {OPS_BUSINESS_STATUS_WORDS[business.status]}
        </Badge>{' '}
        <span className="tm-hint">usetipme.xyz/b/{business.slug}</span>
      </p>
      {outcome && <ActionOutcome outcome={outcome} />}

      {business.nameChange && (
        <Section title="New name">
          <BusinessNewName
            business={business}
            manage={manage}
            onDecide={decideName}
          />
        </Section>
      )}

      <Section title="Details">
        <Facts
          rows={[
            ['Applied', when(business.createdAt)],
            [
              'Verified',
              business.verifiedAt ? when(business.verifiedAt) : 'Not yet',
            ],
            ...(business.suspendedReason
              ? ([['Pause reason', business.suspendedReason]] as [
                  string,
                  React.ReactNode,
                ][])
              : []),
            ['Staff', String(business.members)],
          ]}
        />
        {can(access, 'private.view') && (
          <p>
            <Link href={`/ops/businesses/${business.id}/money`}>
              See its money
            </Link>
          </p>
        )}
      </Section>

      <Section title="Contact">
        {contact ? (
          <>
            <Facts
              rows={[
                ['Name', contact.contactName],
                ['Email', contact.contactEmail],
                ['Phone', contact.contactPhone ?? null],
                ...contact.managers.map(
                  (manager, index) =>
                    [
                      `${ROLE_WORDS[manager.role]} ${index + 1}`,
                      manager.email ?? 'No email on the account',
                    ] as [string, React.ReactNode],
                ),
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
                ['Email', business.contactEmailMasked],
                [
                  'Phone',
                  business.contactPhoneLast4
                    ? `Ending ${business.contactPhoneLast4}`
                    : null,
                ],
              ]}
            />
            {can(access, 'private.view') ? (
              <ReasonAction
                open="Reveal contact"
                field="Why do you need the full contact?"
                submit="Reveal"
                onSubmit={revealWith}
              />
            ) : (
              <p className="tm-hint">
                Hidden. Revealing it needs the private details permission.
              </p>
            )}
          </>
        )}
      </Section>

      <Section title="Locations">
        <LocationList business={business} />
      </Section>

      <Section title="Managers">
        <ManagerList
          business={business}
          manage={manage}
          owners={owners}
          onRemoveOwner={removeOwner}
        />
      </Section>

      <Section title="Daily withdrawal limit">
        <BusinessDailyLimit
          limit={business.withdrawalLimit}
          manage={manage}
          onChange={changeLimit}
        />
      </Section>

      {/* Who pays its withdrawal fee (fee waivers, spec 2026-11-23 §6): businesses have no tip fee. */}
      {can(access, 'fees.manage') && (
        <AccountFeeWaivers owner={{ businessId: business.id }} />
      )}

      {manage && business.status === 'pending' && (
        <Section title="Verify">
          <p>
            Check its name, address and a contact first. Once verified, its
            codes go live and its pages show “Verified business”. Its web
            address can’t change after that, because printed codes are never
            reprinted.
          </p>
          <ReasonAction
            open="Verify…"
            field="What did you check?"
            submit="Verify this business"
            variant="primary"
            onSubmit={(reason) =>
              change(
                'verify',
                reason,
                `${business.name} is verified. Its owners were told their codes are ready to print.`,
              )
            }
          />
        </Section>
      )}
      {manage && business.status === 'verified' && (
        <Section title="Pause">
          <p>
            Pausing stops its location and staff pages at once and ends every
            shift. Tips through a person’s own page carry on.
          </p>
          <ReasonAction
            open="Pause this business…"
            field="Why pause it?"
            submit="Pause this business"
            onSubmit={(reason) =>
              change('suspend', reason, `${business.name} is paused.`)
            }
          />
        </Section>
      )}
      {manage && business.status === 'suspended' && (
        <Section title="Restore">
          <p>
            Restoring brings its pages back. People check in again when they
            start their next shift.
          </p>
          <ReasonAction
            open="Restore this business…"
            field="Why restore it?"
            submit="Restore this business"
            onSubmit={(reason) =>
              change('restore', reason, `${business.name} is back.`)
            }
          />
        </Section>
      )}
    </section>
  );
}

function LocationList({ business }: { business: OpsBusinessDetail }) {
  return (
    <ul className="ops-list" aria-label="Locations">
      {business.locationList.map((location) => (
        <li key={location.id} className="ops-row">
          <span className="ops-row__head">
            <strong>{location.name}</strong>
            {location.closed && <Badge>Closed</Badge>}
          </span>
          <span>{location.address}</span>
          {/* What supporters see at this location, today: before verification, or while
              paused or closed, it shows the "isn't taking tips" state. */}
          <a
            className="tm-hint"
            href={`/b/${business.slug}/${location.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`/b/${business.slug}/${location.slug}: ${location.name}’s public page (opens in a new tab)`}
          >
            /b/{business.slug}/{location.slug}
          </a>
        </li>
      ))}
    </ul>
  );
}

function ManagerList({
  business,
  manage,
  owners,
  onRemoveOwner,
}: {
  business: OpsBusinessDetail;
  manage: boolean;
  owners: number;
  onRemoveOwner: (managerId: string, reason: string) => Promise<string | null>;
}) {
  return (
    <>
      <ul className="ops-list" aria-label="Managers">
        {business.managers.map((manager) => (
          <li key={manager.managerId} className="ops-row">
            <strong>{ROLE_WORDS[manager.role]}</strong>
            <span>{manager.userHint}</span>
            {/* Owner-change lock (14 Nov 2026): owners can't remove each other; TipMe does,
                  with a reason and a second person, and never the last owner. */}
            {manage && manager.role === 'owner' && owners > 1 && (
              <ReasonAction
                open="Remove as owner…"
                field="What did you check with both owners?"
                submit="Remove this owner"
                onSubmit={(reason) => onRemoveOwner(manager.managerId, reason)}
              />
            )}
          </li>
        ))}
      </ul>
      {manage && (
        <p className="tm-hint">
          {owners > 1
            ? 'Owners can’t remove each other. Remove one only on a support request, after checking it with both owners. A second staff member approves it, and every owner is emailed.'
            : 'Its only owner can’t be removed: a business always keeps one.'}
        </p>
      )}
    </>
  );
}

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="ops-dps-row">
      <div className="ops-dps-txt">
        <b>{label}</b>
        <small>{children}</small>
      </div>
    </div>
  );
}

/**
 * The business in the poster list's sheet (reference obiz): its status, address on TipMe, contact
 * hidden with "Reveal…", locations; then "Hold to verify" (or Pause, or Restore) with today's Why,
 * and today's details below: locations, managers and who pays its withdrawal fee.
 */
function SheetView({
  business,
  logo,
  contact,
  outcome,
  manage,
  mayReveal,
  mayWaive,
  owners,
  onReveal,
  onChange,
  onRemoveOwner,
  onChangeLimit,
  onDecideName,
}: {
  business: OpsBusinessDetail;
  logo: string | null;
  contact: OpsBusinessContact | null;
  outcome: ActionOutcomeState | null;
  manage: boolean;
  mayReveal: boolean;
  mayWaive: boolean;
  owners: number;
  onReveal: (reason: string) => Promise<string | null>;
  onChange: (
    action: 'verify' | 'suspend' | 'restore',
    reason: string,
    done: string,
  ) => Promise<string | null>;
  onRemoveOwner: (managerId: string, reason: string) => Promise<string | null>;
  onChangeLimit: (
    dailyLimitMinor: string | null,
    reason: string,
  ) => Promise<string | null>;
  onDecideName: (
    decision: NameDecision,
    reason: string,
  ) => Promise<string | null>;
}) {
  // The change asked for: Verify once held (or Enter), Pause or Restore once pressed.
  const [asking, setAsking] = useState<'verify' | 'suspend' | 'restore' | null>(
    null,
  );
  const status = STATUS_TAG[business.status];
  const ask = (
    action: 'verify' | 'suspend' | 'restore',
    reason: string,
    done: string,
  ) =>
    onChange(action, reason, done).then((problem) => {
      if (!problem) setAsking(null);
      return problem;
    });
  return (
    <div className="ops-dps-page ops-business">
      <div className="business-page__brand">
        <BusinessLogoTile
          name={business.name}
          src={logo}
          className="business-page__logo"
        />
        <span className={opsTagClass(status)}>{status}</span>
      </div>
      {outcome && <ActionOutcome outcome={outcome} />}
      {business.nameChange && (
        <div className="ops-confirm">
          <h3>New name</h3>
          <BusinessNewName
            business={business}
            manage={manage}
            onDecide={onDecideName}
          />
        </div>
      )}
      <Row label="Address on TipMe">usetipme.xyz/b/{business.slug}</Row>
      {contact ? (
        <>
          <Facts
            rows={[
              ['Name', contact.contactName],
              ['Email', contact.contactEmail],
              ['Phone', contact.contactPhone ?? null],
              ...contact.managers.map(
                (manager, index) =>
                  [
                    `${ROLE_WORDS[manager.role]} ${index + 1}`,
                    manager.email ?? 'No email on the account',
                  ] as [string, React.ReactNode],
              ),
            ]}
          />
          <p className="tm-hint">
            Shown because you gave a reason. It is in the audit log.
          </p>
        </>
      ) : (
        <PosterHidden
          label="Contact"
          masked={
            business.contactPhoneLast4
              ? `${business.contactEmailMasked} · phone ending ${business.contactPhoneLast4}`
              : business.contactEmailMasked
          }
          canReveal={mayReveal}
          onReveal={onReveal}
          notAllowed="Hidden. Revealing it needs the private details permission."
        />
      )}
      <div className="ops-dps-row">
        <div className="ops-dps-txt">
          <b>Locations</b>
        </div>
        <b>{business.locationList.length}</b>
      </div>
      <Row label="Applied">{when(business.createdAt)}</Row>
      <Row label="Verified">
        {business.verifiedAt ? when(business.verifiedAt) : 'Not yet'}
      </Row>
      {business.suspendedReason && (
        <Row label="Pause reason">{business.suspendedReason}</Row>
      )}
      <Row label="Staff">{String(business.members)}</Row>
      {mayReveal && (
        <div className="ops-dps-row">
          <div className="ops-dps-txt">
            <b>Its money</b>
            <small>Whether it can withdraw, and where it all went</small>
          </div>
          <Link
            className="dp-pill ops-pill-chip ops-pill-sm"
            href={`/ops/businesses/${business.id}/money`}
          >
            See its money
          </Link>
        </div>
      )}

      {manage && asking === null && (
        <div className="ops-acts">
          {business.status === 'pending' && (
            <HoldPill
              label="Hold to verify"
              name={`Hold to verify ${business.name}`}
              onDone={() => setAsking('verify')}
            />
          )}
          {business.status === 'verified' && (
            <button
              type="button"
              className="dp-pill ops-pill-chip"
              onClick={() => setAsking('suspend')}
            >
              Pause
            </button>
          )}
          {business.status === 'suspended' && (
            <button
              type="button"
              className="dp-pill ops-pill-chip"
              onClick={() => setAsking('restore')}
            >
              Restore
            </button>
          )}
        </div>
      )}
      {manage && asking === 'verify' && business.status === 'pending' && (
        <div className="ops-confirm">
          <p>
            Check its name, address and a contact first. Once verified, its
            codes go live and its pages show “Verified business”. Its web
            address can’t change after that, because printed codes are never
            reprinted.
          </p>
          <ReasonAction
            startOpen
            open="Verify…"
            field="What did you check?"
            submit="Verify this business"
            variant="primary"
            onCancel={() => setAsking(null)}
            onSubmit={(reason) =>
              ask(
                'verify',
                reason,
                `${business.name} is verified. Its owners were told their codes are ready to print.`,
              )
            }
          />
        </div>
      )}
      {manage && asking === 'suspend' && business.status === 'verified' && (
        <div className="ops-confirm">
          <p>
            Pausing stops its location and staff pages at once and ends every
            shift. Tips through a person’s own page carry on.
          </p>
          <ReasonAction
            startOpen
            open="Pause this business…"
            field="Why pause it?"
            submit="Pause this business"
            onCancel={() => setAsking(null)}
            onSubmit={(reason) =>
              ask('suspend', reason, `${business.name} is paused.`)
            }
          />
        </div>
      )}
      {manage && asking === 'restore' && business.status === 'suspended' && (
        <div className="ops-confirm">
          <p>
            Restoring brings its pages back. People check in again when they
            start their next shift.
          </p>
          <ReasonAction
            startOpen
            open="Restore this business…"
            field="Why restore it?"
            submit="Restore this business"
            onCancel={() => setAsking(null)}
            onSubmit={(reason) =>
              ask('restore', reason, `${business.name} is back.`)
            }
          />
        </div>
      )}

      <h3>Locations</h3>
      <LocationList business={business} />
      <h3>Managers</h3>
      <ManagerList
        business={business}
        manage={manage}
        owners={owners}
        onRemoveOwner={onRemoveOwner}
      />
      <h3>Daily withdrawal limit</h3>
      <BusinessDailyLimit
        limit={business.withdrawalLimit}
        manage={manage}
        onChange={onChangeLimit}
      />
      {/* Who pays its withdrawal fee (fee waivers, spec 2026-11-23 §6): businesses have no tip fee. */}
      {mayWaive && <AccountFeeWaivers owner={{ businessId: business.id }} />}
    </div>
  );
}
