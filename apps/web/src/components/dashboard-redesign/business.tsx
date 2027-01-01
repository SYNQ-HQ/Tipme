'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type { BusinessDetail } from '@tipme/contracts';
import { useBusinessPage } from '@/app/dashboard/business/use-business-page';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import {
  useBusinessWeek,
  useStaff,
  useWeekAcross,
} from '@/components/dashboard-poster/business/use-business-poster';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useLook } from '@/lib/business/look-api';
import { useReports } from '@/lib/business/reports-api';
import { isBusinessHomePath } from '@/lib/poster-business';
import { tipCountWord } from '@/lib/poster-tips';
import {
  hubLines,
  partOf,
  partsFor,
  type BusinessPart,
} from '@/lib/redesign-business';
import { lookHub } from '@/lib/redesign-look';
import { reportHub } from '@/lib/redesign-reports';
import { BusinessDetails } from './business-details';
import { FreeChoiceSheet } from './business-free';
import { BusinessLookPart } from './business-look';
import { BusinessMoney } from './business-money';
import { BusinessNotices, OwnPageOffer } from './business-notices';
import { BusinessPlaces } from './business-places';
import { BuySheet, PlanPart, usePlan, type PlanModel } from './business-plan';
import { BusinessReports } from './business-reports';
import { BusinessShare } from './business-share';
import { BusinessTeam } from './business-team';
import { BusinessToday } from './business-today';
import { useBalance, useInvitations } from './business-reads';
import { BusinessWeekPart } from './business-week';
import { Bone, LoadFailedCard, Money } from './parts';
import { SetRow } from './settings-parts';
import { Toast, useToast } from './toast';
import { useWide } from './use-wide';

function onHash(tell: () => void) {
  window.addEventListener('hashchange', tell);
  window.addEventListener('popstate', tell);
  return () => {
    window.removeEventListener('hashchange', tell);
    window.removeEventListener('popstate', tell);
  };
}

/**
 * The redesigned Business (approved on the review board, 24 Dec 2026): its parts. A phone opens a
 * list that says how each one stands; a computer keeps the list beside the part, on this week first.
 * Every read, rule and request is today's own. Next keeps a page you left hidden in the document:
 * draw nothing behind another screen.
 */
export function RedesignBusiness() {
  return isBusinessHomePath(usePathname()) ? <Business /> : null;
}

const Title = () => (
  <div className="dr-title">
    <h1>Business</h1>
  </div>
);

function Empty({
  title,
  words,
  children,
}: {
  title: string;
  words: string;
  children?: ReactNode;
}) {
  return (
    <>
      <Title />
      <section className="dr-card">
        <p className="dr-lead">{title}</p>
        <p className="dr-quiet">{words}</p>
        {children && <div className="dr-acts">{children}</div>}
      </section>
    </>
  );
}

const Loading = () => (
  <>
    <Title />
    <div role="status" className="dr-panel dr-bones">
      <span className="sr-only">Loading your business</span>
      <Bone height={28} width="50%" />
      <Bone height={60} />
      <Bone height={44} />
      <Bone height={44} />
    </div>
  </>
);

function Business() {
  const page = useBusinessPage();
  const { roles, current, detail } = page;
  if (roles === undefined) return <Loading />;
  if (roles === null)
    return (
      <>
        <Title />
        <LoadFailedCard onRetry={async () => window.location.reload()} />
      </>
    );
  if (page.plan && page.missing)
    return (
      <Empty
        title="We can’t find this business"
        words="You may not run it any more."
      >
        {current && (
          <Link
            className="dr-btn dr-btn--white dr-btn--small"
            href="/dashboard/business"
          >
            See your businesses
          </Link>
        )}
      </Empty>
    );
  if (!current)
    return (
      <Empty
        title="You don’t run a business on TipMe"
        words="Add yours so customers can tip your staff."
      >
        {page.signup && (
          <Link
            className="dr-btn dr-btn--white dr-btn--small"
            href="/dashboard/business/apply"
          >
            Create your business
          </Link>
        )}
      </Empty>
    );
  if (!detail)
    return page.failed ? (
      <>
        <Title />
        <LoadFailedCard onRetry={async () => page.refresh()} />
      </>
    ) : (
      <Loading />
    );
  // Another business starts afresh, and so does this one when Business Pro is switched on or off.
  return detail.plan ? (
    <WithPlan key={`${detail.id}-plan`} page={page} business={detail} />
  ) : (
    <Open key={detail.id} page={page} business={detail} plan={null} />
  );
}

type Page = ReturnType<typeof useBusinessPage>;

function WithPlan({
  page,
  business,
}: {
  page: Page;
  business: BusinessDetail;
}) {
  return (
    <Open
      page={page}
      business={business}
      plan={usePlan(business, page.refresh)}
    />
  );
}

function Open({
  page,
  business,
  plan,
}: {
  page: Page;
  business: BusinessDetail;
  /** Null while Business Pro is switched off. */
  plan: PlanModel | null;
}) {
  const hash = useSyncExternalStore(
    onHash,
    () => location.hash,
    () => '',
  );
  // "Skip to content" goes to #main on whichever part is open: it never closes it.
  const [kept, setKept] = useState(hash);
  if (hash !== '#main' && hash !== kept) setKept(hash);
  const wide = useWide();
  const owner = business.you.role === 'owner';
  const parts = partsFor({
    owner,
    plans: plan !== null,
    extras: business.extras === true,
  });
  const asked = partOf(hash === '#main' ? kept : hash);
  const part =
    parts.find(({ id }) => id === asked)?.id ?? (wide ? 'week' : null);
  const { text, say } = useToast();
  const [sheet, setSheet] = useState<'buy' | 'free' | null>(null);

  const staff = useStaff(business);
  const across = useWeekAcross(business);
  const totals = useBusinessWeek(business, across.attempt);
  const invitations = useInvitations(business.id);
  const balance = useBalance(business.id, owner);
  const reports = useReports(
    business.id,
    business.extras === true &&
      business.plan === 'pro' &&
      (part === 'reports' || part === null),
  );
  const look = useLook(business.id, part === 'look');

  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [part]);

  // Thanks only for what the API says: the plan is on, and the payment is in.
  const thanks = plan?.thanks ?? null;
  const thanked = plan?.thanked;
  useEffect(() => {
    if (!thanks) return;
    say(thanks);
    thanked?.();
  }, [thanks, thanked, say]);

  const { freeLimits: free } = business;
  const { members } = staff;
  const openPlaces = business.locations.filter((place) => !place.closed);
  const suggested = staff.shares?.find(
    (row) => row.state === 'pending' && row.proposedBy === 'member',
  );
  const lines: Record<BusinessPart, ReactNode> = {
    reports: reportHub({ plan: business.plan, answer: reports.newest }),
    look: lookHub(business.plan),
    ...hubLines({
      status: business.status,
      free,
      members,
      waiting: invitations.rows?.length ?? null,
      tips:
        across.week.state === 'ready' && across.week.fewer === 0
          ? across.week.total
          : null,
      places: openPlaces.map((place) => place.name),
      suggested: suggested?.shownName ?? null,
      plan: business.plan,
    }),
  };
  if (
    business.status === 'verified' &&
    across.week.state === 'ready' &&
    totals &&
    'totalMinor' in totals.total
  )
    lines.week = (
      <>
        <Money minor={totals.total.totalMinor} />, {across.week.total}{' '}
        {tipCountWord(across.week.total)}
      </>
    );
  const needsBank =
    balance !== null &&
    (balance.payoutAccount === 'needed' ||
      balance.payoutAccount === 'setting_up');
  if (balance)
    lines.money = needsBank ? (
      'Add your bank account'
    ) : (
      <>
        <Money minor={balance.balanceMinor} /> in the balance
      </>
    );
  const attention: Partial<Record<BusinessPart, boolean>> = {
    share: Boolean(suggested),
    money: needsBank,
    plan: plan?.state === 'grace' || plan?.state === 'ended',
  };
  const dot = (id: BusinessPart) =>
    attention[id] && (
      <i className="dr-need">
        <span className="sr-only">Needs your attention</span>
      </i>
    );

  const shared = { business, say };
  const PART: Record<BusinessPart, () => ReactNode> = {
    week: () => (
      <BusinessWeekPart {...shared} across={across} totals={totals} />
    ),
    reports: () => <BusinessReports {...shared} reports={reports} />,
    today: () => <BusinessToday business={business} staff={staff} />,
    team: () => (
      <BusinessTeam
        {...shared}
        plan={plan}
        staff={staff}
        invitations={invitations}
        onChange={page.refresh}
        onChoose={() => setSheet('free')}
      />
    ),
    places: () => <BusinessPlaces {...shared} onChange={page.onChange} />,
    look: () => (
      <BusinessLookPart
        {...shared}
        read={look}
        logo={page.logo}
        staff={(members ?? []).map((person) => person.shownName)}
        renew={
          plan?.canBuy ? (
            <button
              type="button"
              className="dr-btn dr-btn--black dr-btn--small"
              onClick={() => setSheet('buy')}
            >
              Renew Business Pro
            </button>
          ) : (
            <a className="dr-btn dr-btn--black dr-btn--small" href="#plan">
              See your plan
            </a>
          )
        }
      />
    ),
    share: () => <BusinessShare {...shared} shares={staff.shares} />,
    money: () => <BusinessMoney business={business} />,
    plan: () =>
      plan && (
        <PlanPart
          business={business}
          model={plan}
          staff={members?.length ?? null}
          onBuy={() => setSheet('buy')}
          say={say}
        />
      ),
    details: () => (
      <BusinessDetails business={business} onChange={page.onChange} say={say} />
    ),
  };
  const title = (id: BusinessPart) =>
    parts.find((entry) => entry.id === id)!.title;
  const top = wide || !part;

  return (
    <div className="dr-biz">
      {top ? (
        <header className="dr-place__top">
          <BusinessLogoTile
            name={business.name}
            src={page.logo}
            className="dr-place__mark"
          />
          <span>
            <h1 ref={heading} tabIndex={-1}>
              {business.name}
            </h1>
            {business.status !== 'verified' && (
              <span
                className={`dr-tag dr-tag--${business.status === 'pending' ? 'wait' : 'bad'}`}
              >
                {business.status === 'pending'
                  ? 'Waiting for TipMe'
                  : 'Paused by TipMe'}
              </span>
            )}
          </span>
        </header>
      ) : (
        <>
          <a className="dr-setback" href="#">
            <NavIcon name="chev" />
            {business.name}
          </a>
          <div className="dr-title">
            <h1 ref={heading} tabIndex={-1}>
              {title(part!)}
            </h1>
          </div>
        </>
      )}
      {top && (
        <BusinessNotices
          business={business}
          staff={members?.length ?? null}
          sharesOn={page.sharesOn}
          signup={page.signup}
          plan={plan}
          onBuy={() => setSheet('buy')}
          onChoose={() => setSheet('free')}
        />
      )}
      <div className="dr-set">
        {wide && (
          <nav className="dr-setnav" aria-label="Business">
            {parts.map(({ id, title: name }) => (
              <a
                key={id}
                href={`#${id}`}
                aria-current={part === id ? 'page' : undefined}
              >
                {name}
                {dot(id)}
              </a>
            ))}
          </nav>
        )}
        <div className="dr-setpart">
          {part ? (
            <section key={part} aria-label={title(part)}>
              {PART[part]()}
            </section>
          ) : (
            <nav className="dr-panel dr-setlist" aria-label="Business">
              {parts.map(({ id, title: name }) => (
                <SetRow
                  key={id}
                  title={name}
                  now={lines[id]}
                  after={dot(id)}
                  href={`#${id}`}
                />
              ))}
            </nav>
          )}
          {top && page.accountOnly && <OwnPageOffer />}
        </div>
      </div>
      {sheet === 'buy' && plan && (
        <BuySheet
          business={business}
          model={plan}
          onClose={() => {
            plan.clearProblem();
            setSheet(null);
          }}
        />
      )}
      {sheet === 'free' && free && members && (
        <FreeChoiceSheet
          business={business}
          free={free}
          members={members}
          onClose={() => setSheet(null)}
          onSaved={(next) => {
            setSheet(null);
            page.onChange(next);
            say('Saved');
          }}
        />
      )}
      <Toast text={text} />
    </div>
  );
}
