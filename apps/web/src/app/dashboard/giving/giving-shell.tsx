'use client';
import Link from 'next/link';
import { useEffect, useId, useState, type JSX } from 'react';
import type { GivingOrganisationDetail, MyGivingRoles } from '@tipme/contracts';
import {
  GIVING_COPY,
  GIVING_ROUTE_COPY,
  GIVING_SETTLEMENT_COPY,
} from '@tipme/contracts/copy';
import { givingMay } from '@tipme/domain';
import { Button, EmptySlip, Skeleton, Slip, StateLine } from '@tipme/ui';
import NotFound from '@/app/not-found';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import { clearJoinLink, takeJoinCode } from '@/lib/business/join-link';
import { usePrivateLogo } from '@/lib/business/logo';
import { hashTarget } from '@/lib/giving/get-ready';
import { mayReadBank } from '@/lib/giving/settlement-bank';
import { chooseOrganisation } from '@/lib/giving/dashboard-period';
import {
  settlementHref,
  useOrganisationBank,
  type BankHandle,
} from '@/lib/giving/giving-settlement-api';
import { mayReadSettlement } from '@/lib/giving/giving-settlement-view';
import {
  acceptGivingInvitation,
  announceGivingRolesChanged,
  declineGivingInvitation,
  givingImagePreviewPath,
  loadGivingOrganisation,
  loadGivingRoles,
} from '@/lib/giving/setup-api';
import { GetReadyChecklist } from './get-ready';
import { GivingOverviewSection } from './overview';
import { AdminsSection } from './sections/admins';
import { BranchesSection } from './sections/branches';
import { CategoriesSection } from './sections/categories';
import { CodesSection } from './sections/codes';
import { LookSection } from './sections/look';
import { PlanSection } from './sections/plan';
import { ProfileSection } from './sections/profile';
import { RouteSection } from './sections/giving-route-section';
import { SettingsSection } from './sections/settings';
import { SettlementBankSection } from './sections/settlement-bank';
import { VerificationSection } from './sections/verification';

const COPY = GIVING_COPY.setup;
/** The section headings: setup's, plus slice 2's "How gifts reach you" and slice 3's Settlement. */
const SECTION_TITLES = {
  ...COPY.sections,
  route: GIVING_ROUTE_COPY.dashboard.title,
  settlement: GIVING_SETTLEMENT_COPY.nav,
} as const;

export type SectionProps = {
  organisation: GivingOrganisationDetail;
  /** A write answered with the organisation: every section and the heading show it at once. */
  onChange: (next: GivingOrganisationDetail) => void;
};

/** What every section is given: the owner's bank, read once and shared with the checklist. */
export type SectionHandles = SectionProps & { bank: BankHandle };

/**
 * The setup sections (spec §3's table), each shown only to the roles that may use it: the owner and
 * HQ admins set up the organisation; a branch admin sees only their branch's categories and code;
 * Finance and Viewers see no setup at all. Task 13's Plan is the owner's alone (Task 11's money
 * views sit above these, in overview.tsx).
 */
const SECTIONS: readonly {
  id: keyof typeof SECTION_TITLES;
  Card: (props: SectionHandles) => JSX.Element;
  shows: (organisation: GivingOrganisationDetail) => boolean;
}[] = [
  {
    id: 'verification',
    Card: VerificationSection,
    shows: (o) => givingMay(o.role, 'edit_profile'),
  },
  {
    id: 'plan',
    Card: PlanSection,
    shows: (o) => givingMay(o.role, 'manage_verification_plan'),
  },
  {
    id: 'settlement',
    Card: SettlementLink,
    // Slice 3b: the owner, HQ admins, Finance and branch admins (a branch admin's is its branch's).
    shows: (o) => mayReadSettlement(o.role),
  },
  {
    id: 'bank',
    Card: SettlementBankSection,
    // Checked against the registered name TipMe verified, so only once verified. The owner changes
    // it; HQ admins, Finance and Viewers see it.
    shows: (o) => mayReadBank(o.role) && o.status === 'verified',
  },
  {
    id: 'profile',
    Card: ProfileSection,
    shows: (o) => givingMay(o.role, 'edit_profile'),
  },
  {
    id: 'categories',
    Card: CategoriesSection,
    shows: (o) =>
      givingMay(o.role, 'manage_org_categories') || o.role === 'branch_admin',
  },
  {
    id: 'branches',
    Card: BranchesSection,
    shows: (o) => givingMay(o.role, 'manage_branches_admins'),
  },
  {
    id: 'admins',
    Card: AdminsSection,
    shows: (o) => givingMay(o.role, 'manage_branches_admins'),
  },
  {
    id: 'codes',
    Card: CodesSection,
    shows: (o) =>
      givingMay(o.role, 'manage_org_categories') || o.role === 'branch_admin',
  },
  {
    id: 'look',
    Card: LookSection,
    shows: (o) => givingMay(o.role, 'edit_profile'),
  },
  {
    id: 'route',
    Card: RouteSection,
    shows: (o) => givingMay(o.role, 'edit_profile') && o.status === 'verified',
  },
  {
    id: 'settings',
    Card: SettingsSection,
    shows: (o) => givingMay(o.role, 'edit_profile'),
  },
];

/** Slice 3b: the way to the Settlement view, next to Plan. */
function SettlementLink({ organisation }: SectionHandles) {
  return (
    <div className="giving-settlement-link">
      <p className="tm-hint">{GIVING_SETTLEMENT_COPY.navLead}</p>
      <p>
        <Link
          href={settlementHref(organisation.id)}
          data-testid="giving-settlement-link"
        >
          {GIVING_SETTLEMENT_COPY.navLink}
        </Link>
      </p>
    </div>
  );
}

/** `#join=<code>` (Task 4's invitation link): accept or decline it with this account. */
function JoinInvitation({ onJoined }: { onJoined: (id: string) => void }) {
  // Read in the browser only: the dashboard draws there, once signed in.
  const [code, setCode] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : takeJoinCode(),
  );
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<{ tone: 'error' | 'status'; text: string }>({
    tone: 'status',
    text: '',
  });
  if (!code)
    return line.text ? (
      <StateLine tone={line.tone}>{line.text}</StateLine>
    ) : (
      <></>
    );
  const answer = async (accept: boolean) => {
    setBusy(true);
    const result = accept
      ? await acceptGivingInvitation(code)
      : await declineGivingInvitation(code);
    setBusy(false);
    if (!result.ok && result.code === 'NETWORK') {
      setLine({ tone: 'error', text: COPY.offline });
      return;
    }
    clearJoinLink();
    setCode(null);
    if (!result.ok) {
      setLine({ tone: 'error', text: COPY.join.invalid });
      return;
    }
    if (accept && result.data) {
      setLine({ tone: 'status', text: COPY.join.accepted });
      announceGivingRolesChanged();
      onJoined(result.data.organisationId);
    } else setLine({ tone: 'status', text: COPY.join.declined });
  };
  return (
    <Slip
      tone="waiting"
      title={COPY.join.title}
      actions={
        <>
          <Button
            variant="continue"
            disabled={busy}
            onClick={() => void answer(true)}
          >
            {COPY.join.accept}
          </Button>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void answer(false)}
          >
            {COPY.join.decline}
          </Button>
        </>
      }
    >
      <p>{COPY.join.body}</p>
    </Slip>
  );
}

/**
 * Dashboard → Giving (TipMe Giving, Task 10), following the Business page: what this login helps
 * run, a picker when there are several, and the setup sections its role may use once the
 * organisation's detail loads. With the `giving` switch off the roles read is a 404 and the page is
 * the site's generic not-found, so nothing shows that Giving exists.
 */
export function GivingShell() {
  const pickerId = useId();
  const [roles, setRoles] = useState<MyGivingRoles | null | undefined>(
    undefined,
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Kept with the organisation it belongs to, so switching never shows the last one's detail.
  const [loaded, setLoaded] = useState<{
    id: string;
    attempt: number;
    detail: GivingOrganisationDetail | null;
  } | null>(null);

  // An `?org=` that isn't this login's: the generic not-found, as the money pages show.
  const [foreign, setForeign] = useState(false);

  const readRoles = (prefer?: string) =>
    void loadGivingRoles().then((found) => {
      setRoles(found);
      const ids = (found?.organisations ?? []).map((entry) => entry.id);
      // Just joined: the organisation joined, else the first one.
      if (prefer !== undefined) {
        setForeign(false);
        setChosen(ids.includes(prefer) ? prefer : (ids[0] ?? null));
        return;
      }
      // Otherwise the address decides (chooseOrganisation): `?org=` when it is this login's, the
      // first one when it names none, and never another organisation's page in its place.
      const asked = new URLSearchParams(window.location.search).get('org');
      const id = chooseOrganisation(asked, ids);
      setForeign(asked !== null && id === null);
      setChosen(id);
    });
  useEffect(() => readRoles(), []);

  useEffect(() => {
    if (!chosen) return;
    void loadGivingOrganisation(chosen).then((result) =>
      setLoaded({
        id: chosen,
        attempt,
        detail: result.ok ? result.data : null,
      }),
    );
  }, [chosen, attempt]);
  const current = loaded?.id === chosen ? loaded : null;
  const detail = current?.detail ?? null;
  // A notice's `#verification` link opens before the organisation has loaded, so the browser has
  // nothing to scroll to. Once a detail renders, go to what the address names. No smooth scroll:
  // reduced motion holds.
  const detailId = detail?.id;
  useEffect(() => {
    if (!detailId) return;
    const target = hashTarget(window.location.hash);
    if (target)
      document.getElementById(target)?.scrollIntoView({ block: 'start' });
  }, [detailId]);
  // Only the seats that may see a verified organisation's bank read it (the rest are refused).
  const bank = useOrganisationBank(
    detail?.id ?? '',
    detail !== null && mayReadBank(detail.role) && detail.status === 'verified',
  );
  const logo = usePrivateLogo(
    detail ? givingImagePreviewPath(detail.id, 'logo') : '',
    detail?.logoPath,
  );

  const choose = (id: string) => {
    setChosen(id);
    // The address names the organisation, so the account menu wears it and a reload keeps it.
    history.replaceState(
      null,
      '',
      `/dashboard/giving?org=${encodeURIComponent(id)}`,
    );
  };

  if (roles === undefined)
    return (
      <div className="dashboard-section business-page giving-page">
        <Skeleton label={COPY.loading} />
      </div>
    );
  if (roles === null || foreign) return <NotFound />;
  const organisations = roles.organisations;
  const entry = organisations.find((o) => o.id === chosen);
  const name = detail?.name ?? entry?.name ?? COPY.navLabel;
  return (
    <div className="dashboard-section business-page giving-page">
      <header className="business-page__head">
        <div className="business-page__brand">
          {entry && (
            <BusinessLogoTile
              name={name}
              src={logo}
              className="business-page__logo"
            />
          )}
          <h1>{name}</h1>
        </div>
        {detail && (
          <p className="tm-hint" data-testid="giving-status">
            {COPY.status[detail.status]} ·{' '}
            {COPY.planLine(detail.role, detail.plan)}
          </p>
        )}
        {detail && (
          <p className="giving-page__link">
            <Link href={detail.links.page} target="_blank">
              {COPY.viewPage}
            </Link>
          </p>
        )}
      </header>
      <JoinInvitation onJoined={(id) => readRoles(id)} />
      {organisations.length > 1 && (
        <div className="tm-field business-page__picker">
          <label htmlFor={pickerId}>{COPY.picker}</label>
          <select
            id={pickerId}
            className="tm-input"
            value={chosen ?? ''}
            onChange={(event) => choose(event.target.value)}
          >
            {organisations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {!entry ? (
        <EmptySlip
          title={COPY.noneTitle}
          action={<Link href="/dashboard/giving/register">{COPY.hatAdd}</Link>}
        >
          <p>{COPY.noneBody}</p>
        </EmptySlip>
      ) : !current ? (
        <Skeleton label={COPY.loading} />
      ) : !detail ? (
        <div className="business-details">
          <StateLine tone="error">{COPY.loadFailed}</StateLine>
          <Button variant="secondary" onClick={() => setAttempt((n) => n + 1)}>
            {COPY.tryAgain}
          </Button>
        </div>
      ) : (
        <>
          {/* Task 11: the money views come first, for every role (a branch admin's are their branch's). */}
          <GetReadyChecklist organisation={detail} bank={bank} />
          <GivingOverviewSection key={detail.id} organisation={detail} />
          <GivingSections
            organisation={detail}
            bank={bank}
            onChange={(next) =>
              setLoaded({ id: next.id, attempt, detail: next })
            }
          />
        </>
      )}
    </div>
  );
}

function GivingSections({ organisation, onChange, bank }: SectionHandles) {
  const shown = SECTIONS.filter((section) => section.shows(organisation));
  // Finance and Viewers set nothing up, even where they read the bank card (spec §8) or Settlement:
  // they are still told setup is the owner's and admins'.
  const setsUp = shown.some(({ id }) => id !== 'bank' && id !== 'settlement');
  return (
    <>
      {!setsUp && <p className="tm-hint">{COPY.readOnlyRole}</p>}
      {shown.map(({ id, Card }) => (
        <section
          key={`${organisation.id}-${id}`}
          id={id}
          aria-labelledby={`${id}-title`}
          className="business-section giving-section"
        >
          <h2 id={`${id}-title`}>{SECTION_TITLES[id]}</h2>
          <Card organisation={organisation} onChange={onChange} bank={bank} />
        </section>
      ))}
    </>
  );
}
