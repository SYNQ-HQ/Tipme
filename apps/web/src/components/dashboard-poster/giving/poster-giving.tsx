'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  useEffect,
  useId,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
import type {
  GivingOrganisationDetail,
  GivingOverview,
  GivingPaidOut,
  MyGivingRoles,
} from '@tipme/contracts';
import { GIVING_COPY, GIVING_SETTLEMENT_COPY } from '@tipme/contracts/copy';
import { branchesInForce, givingMay } from '@tipme/domain';
import { Skeleton } from '@tipme/ui';
import { SECTIONS, SECTION_TITLES } from '@/app/dashboard/giving/giving-shell';
import {
  KINDS,
  trendBars,
  useGivingOverview,
} from '@/app/dashboard/giving/overview';
import { useGivingPage } from '@/app/dashboard/giving/use-giving-page';
import { useJoinInvitation } from '@/app/dashboard/giving/use-join-invitation';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { usePanel } from '@/components/dashboard/use-panel';
import { GivingRing } from '@/components/giving/giving-ring';
import { formatNaira } from '@/lib/demo-amount';
import { givingHref } from '@/lib/giving/dashboard-api';
import {
  paidOutPath,
  settlementHref,
  type BankHandle,
} from '@/lib/giving/giving-settlement-api';
import { readsOrganisationMoney } from '@/lib/giving/giving-settlement-view';
import { dateOf, dateTimeOf } from '@/lib/lagos-time';
import { nairaBig } from '@/lib/poster-business';
import {
  giftLean,
  givingChartBars,
  isGivingHomePath,
  sayCount,
  setupTarget,
} from '@/lib/poster-giving';
import { givingHomeState } from '@/lib/poster-giving-states';
import { Chip } from '../chip';
import { useCountUp } from '../lower/use-count-up';
import { NavIcon } from '../nav-icons';
import { PosterSticker } from '../poster-sticker';
import { Stamp } from '../stamp';
import { Tape } from '../tape';
import { PosterGetReady } from './poster-giving-ready';
import { POSTER_SETUP_CARDS } from './poster-giving-setup-cards';
import {
  GivingJoinPage,
  GivingLost,
  GivingNone,
  GivingOrgFailed,
  GivingRolesLoading,
  JoinSlip,
  type JoinHandle,
} from './poster-giving-states';
import {
  Amount,
  AmountText,
  HIDDEN_DIGITS,
  HiddenDigits,
  useAmountsHidden,
} from '../hidden-amount';

// The poster Giving home behind the dashboard_poster switch: the Giving board's G1 (15 Dec 2026) on
// the ink scene. Presentation only: every read, role check, number and action is today's
// (useGivingPage, useGivingOverview, today’s Paid out read and today’s setup sections). Styles: the
// poster Giving sheet, under .dpg.

const SETUP = GIVING_COPY.setup;
const COPY = GIVING_COPY.dashboard;
const PAID = GIVING_SETTLEMENT_COPY.paidOut;

const sticker = (
  <PosterSticker
    kind="heart"
    style={{ top: '4%', right: '3%', '--sr': '-14deg' } as CSSProperties}
  />
);

/**
 * The poster Giving home. Next keeps an earlier route mounted but hidden (cacheComponents), so this
 * renders nothing on any path but its own.
 */
export function PosterGiving() {
  const path = usePathname();
  if (!isGivingHomePath(path)) return null;
  return <GivingHome />;
}

/** The page root on the ink scene; the giant sticker sits in the head. */
function Scene({
  children,
  busy = false,
}: {
  children: ReactNode;
  busy?: boolean;
}) {
  return (
    <div className="dp dpg" aria-busy={busy || undefined}>
      {children}
    </div>
  );
}

/** The poster head (board .ghd): whatever the state shows, under the organisation's lines. */
function Head({
  children,
  labelled = true,
}: {
  children: ReactNode;
  /** False while loading: there is no heading yet to name the section. */
  labelled?: boolean;
}) {
  return (
    <section
      className="dpg-hd"
      aria-labelledby={labelled ? 'dpg-hi' : undefined}
    >
      {children}
    </section>
  );
}

/** A small arrow out of the box: the giving page opens in a new tab. */
function OutIcon() {
  return (
    <svg
      className="dpg-out"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
    </svg>
  );
}

function GivingHome() {
  const {
    roles,
    chosen,
    foreign,
    current,
    detail,
    bank,
    logo,
    choose,
    readRoles,
    retry,
    onChange,
  } = useGivingPage();

  const join = useJoinInvitation((id) => readRoles(id));
  const entry = roles?.organisations.find((o) => o.id === chosen);
  // Which state shows (board G22): today's reads decide it (givingHomeState).
  const state = givingHomeState({
    roles,
    foreign,
    hasEntry: entry !== undefined,
    hasCurrent: current !== null,
    hasDetail: detail !== null,
    joinPending: join.code !== null || join.line.text !== '',
  });

  // Giving is off, the roles read failed, or `?org=` isn't this login's: the dashboard's 404.
  if (state === 'lost') return <GivingLost />;
  // Nobody's organisation yet, and an invitation to answer: the join slip alone, on the base.
  if (state === 'join') return <GivingJoinPage join={join} />;
  const top = (
    <Top
      ready={roles !== undefined}
      organisations={roles?.organisations ?? []}
      entry={entry}
      chosen={chosen}
      choose={choose}
      detail={detail}
      logo={logo}
      join={join}
      sticker={state !== 'failed'}
    />
  );
  if (state === 'failed')
    return (
      <GivingOrgFailed
        name={entry?.name ?? SETUP.navLabel}
        retry={retry}
        answered={current}
        top={top}
      />
    );
  return (
    <Scene busy={state === 'loading' || state === 'orgLoading'}>
      {/* Always the first thing in the scene, whatever the state below: the join slip and the
          picker keep their place (and their focus and words) while the organisation loads. */}
      {top}
      {state === 'loading' ? (
        <GivingRolesLoading head={COPY.cards.total} />
      ) : state === 'none' ? (
        // Nobody's organisation yet: today's words and its way to register one, "Give." (G22).
        <GivingNone />
      ) : state === 'orgLoading' || !detail ? (
        // The organisation is loading: the board's loading state (the ₦ alone, a skeleton card).
        <>
          <Head>
            <Chip>{SETUP.navLabel}</Chip>
            <h1 id="dpg-hi" className="dp-hi dpg-hi dp-rl">
              <span className="dp-sr">{entry?.name}: </span>
              {COPY.cards.total}
            </h1>
            <div className="dpg-big dp-rl" aria-hidden="true">
              <span className="dpg-cur">₦</span>
            </div>
          </Head>
          <div className="dpg-card dpg-ink">
            <Skeleton label={SETUP.loading} />
          </div>
        </>
      ) : (
        <Loaded
          key={detail.id}
          organisation={detail}
          bank={bank}
          onChange={onChange}
        />
      )}
    </Scene>
  );
}

/**
 * The sticker, the join slip, the organisation's tile, name and standing, its page and the picker.
 * On a failed read (`sticker` false, the base scene) only the join slip and the picker stay.
 */
function Top({
  ready,
  organisations,
  entry,
  chosen,
  choose,
  detail,
  logo,
  join,
  sticker: withSticker,
}: {
  ready: boolean;
  organisations: MyGivingRoles['organisations'];
  entry: MyGivingRoles['organisations'][number] | undefined;
  chosen: string | null;
  choose: (id: string) => void;
  detail: GivingOrganisationDetail | null;
  logo: string | null;
  join: JoinHandle;
  sticker: boolean;
}) {
  const pickerId = useId();
  const name = detail?.name ?? entry?.name ?? SETUP.navLabel;
  return (
    <div className="dpg-top">
      {withSticker && sticker}
      {ready && <JoinSlip join={join} />}
      {entry && withSticker && (
        <div className="dpg-org dp-rl">
          <BusinessLogoTile name={name} src={logo} className="dpg-tile" />
          <div className="dpg-orgname">
            <b>{name}</b>
            {detail && (
              <span data-testid="giving-status">
                {SETUP.status[detail.status]} ·{' '}
                {SETUP.planLine(detail.role, detail.plan)}
              </span>
            )}
          </div>
        </div>
      )}
      {entry && detail && (
        <p className="dpg-links dp-rl">
          <Link className="dpg-link" href={detail.links.page} target="_blank">
            {SETUP.viewPage}
            <OutIcon />
          </Link>
        </p>
      )}
      {organisations.length > 1 && (
        <div className="tm-field dpg-ink dpg-picker dp-rl">
          <label htmlFor={pickerId}>{SETUP.picker}</label>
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
    </div>
  );
}

/** The head, the tape, the overview and the setup rows, once the organisation is read. */
function Loaded({
  organisation,
  bank,
  onChange,
}: {
  organisation: GivingOrganisationDetail;
  bank: BankHandle;
  onChange: (next: GivingOrganisationDetail) => void;
}) {
  const id = useId();
  const {
    today,
    kind,
    choose,
    draft,
    setDraft,
    period,
    data,
    error,
    reload,
    showCustom,
    longRefused,
  } = useGivingOverview(organisation);
  // Today's Paid out read (slice 3b): for the owner, HQ admins and Finance only, apart from the gift
  // totals, made only where today's card is mounted.
  const money = readsOrganisationMoney(organisation.role);
  // A refused period (today's 92-day check, or the API's 409) shows only its error, as today's
  // page replaces the whole body with it.
  const shown = longRefused ? null : data;
  const failed = error === 'load' && !data && !longRefused;
  const counted = useCountUp(
    shown ? Number(BigInt(shown.totalMinor) / BigInt(100)) : null,
  );
  const total = shown ? nairaBig(shown.totalMinor, counted) : '';
  // Sized for the final figure, so the count-up never changes the type size on its way.
  const hidden = useAmountsHidden();
  const digits = !shown
    ? 1
    : hidden
      ? HIDDEN_DIGITS.length
      : formatNaira(shown.totalMinor).length - 1;
  const quick = quickLinks(organisation);

  return (
    <>
      <Head>
        <Chip>{COPY.overviewTitle}</Chip>
        <h1 id="dpg-hi" className="dp-hi dpg-hi dp-rl">
          <span className="dp-sr">{organisation.name}: </span>
          {COPY.cards.total}
        </h1>
        {failed || longRefused ? null : (
          <div
            className="dpg-big dp-rl"
            data-testid="giving-total"
            aria-busy={shown ? undefined : true}
            style={{ '--n': digits + 0.6 } as CSSProperties}
          >
            <span className="dpg-cur">₦</span>
            {shown && (hidden ? <HiddenDigits /> : <span>{total}</span>)}
          </div>
        )}
        {shown && (
          <p className="dp-say dpg-say dp-rl" data-testid="giving-say">
            {shown.count === 0 ? (
              COPY.noGifts
            ) : (
              <>
                <em>{sayCount(shown.count)}</em> in this period.{' '}
                {COPY.countsOnly}
              </>
            )}
          </p>
        )}
        <div className="dpg-period dp-rl">
          <div className="dpg-seg" role="group" aria-label={COPY.period}>
            {KINDS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={kind === option}
                onClick={() => choose(option)}
              >
                {COPY.periods[option]}
              </button>
            ))}
          </div>
          {kind === 'custom' && (
            <form className="dpg-custom dpg-ink" onSubmit={showCustom}>
              <div className="tm-field">
                <label htmlFor={`${id}-from`}>{COPY.from}</label>
                <input
                  id={`${id}-from`}
                  className="tm-input"
                  type="date"
                  value={draft.from}
                  max={today}
                  onChange={(event) =>
                    setDraft({ ...draft, from: event.target.value })
                  }
                />
              </div>
              <div className="tm-field">
                <label htmlFor={`${id}-to`}>{COPY.to}</label>
                <input
                  id={`${id}-to`}
                  className="tm-input"
                  type="date"
                  value={draft.to}
                  max={today}
                  onChange={(event) =>
                    setDraft({ ...draft, to: event.target.value })
                  }
                />
              </div>
              <button type="submit" className="dp-pill dpg-pill-ghost">
                {COPY.show}
              </button>
            </form>
          )}
          {longRefused && (
            <p className="dpg-err" role="alert">
              {COPY.longRange}
            </p>
          )}
          <p className="dpg-status" aria-live="polite">
            {dateOf(`${period.from}T12:00:00Z`)} –{' '}
            {dateOf(`${period.to}T12:00:00Z`)}
          </p>
        </div>
        {failed && (
          <div className="dpg-ink dpg-failed">
            <LoadFailed title={COPY.loadFailed} onRetry={reload} />
          </div>
        )}
        <div className="dp-acts dp-rl">
          <Link
            className="dp-pill dpg-pill-p"
            href={givingHref.transactions(organisation.id)}
          >
            {COPY.quick.transactions}
          </Link>
        </div>
        {shown && (
          <div
            className="dp-stamps dpg-stamps dp-rv"
            data-testid="giving-cards"
          >
            <Stamp label={COPY.cards.count} value={String(shown.count)} />
            <Stamp
              label={COPY.cards.average}
              value={<Amount minor={shown.averageMinor} />}
            />
            {money && (
              <PaidOutStamp organisationId={organisation.id} period={period} />
            )}
          </div>
        )}
        {shown && money && (
          <p className="dpg-hint dp-rl">
            {PAID.title}: {PAID.hint}{' '}
            <Link className="dpg-link" href={settlementHref(organisation.id)}>
              {PAID.link}
            </Link>
          </p>
        )}
        {quick.length > 0 && (
          <nav className="dpg-nav dp-rl" aria-label={COPY.quickTitle}>
            {quick.map((link) =>
              link.hash ? (
                <a key={link.label} href={link.href}>
                  {link.label}
                </a>
              ) : (
                <Link key={link.label} href={link.href}>
                  {link.label}
                </Link>
              ),
            )}
          </nav>
        )}
      </Head>
      {shown && shown.count > 0 && (
        <div className="dpg-tapegap">
          <Tape
            tone="black"
            angle={-2.2}
            items={shown.recent.map((gift) => ({
              id: gift.id,
              content: (
                <>
                  {gift.category}{' '}
                  <b>
                    <Amount minor={gift.amountMinor} />
                  </b>
                </>
              ),
            }))}
          />
        </div>
      )}
      <ReadOnlyLine organisation={organisation} />
      {!shown && !failed && !longRefused && (
        <div className="dpg-card dpg-ink dpg-loading">
          <Skeleton label={COPY.loading} />
        </div>
      )}
      {shown && <Overview organisation={organisation} data={shown} />}
      <Setup organisation={organisation} bank={bank} onChange={onChange} />
    </>
  );
}

/** Today's quick actions, each shown to the roles today's page shows it to; Transactions leads. */
function quickLinks(organisation: GivingOrganisationDetail) {
  const out: { label: string; href: string; hash: boolean }[] = [];
  if (givingMay(organisation.role, 'view_all'))
    out.push({
      label: COPY.quick.audit,
      href: givingHref.audit(organisation.id),
      hash: false,
    });
  // A branch admin's reports are their own branch's (Task 15).
  if (givingMay(organisation.role, 'reports', { ownBranch: true }))
    out.push({
      label: COPY.quick.reports,
      href: givingHref.reports(organisation.id),
      hash: false,
    });
  if (
    givingMay(organisation.role, 'manage_org_categories') ||
    organisation.role === 'branch_admin'
  )
    out.push(
      { label: COPY.quick.categories, href: '#categories', hash: true },
      { label: COPY.quick.codes, href: '#codes', hash: true },
    );
  if (
    givingMay(organisation.role, 'manage_branches_admins') &&
    branchesInForce(organisation)
  )
    out.push({ label: COPY.quick.branches, href: '#branches', hash: true });
  return out;
}

/** Paid out in the period: today's read, as the head's white stamp. */
function PaidOutStamp({
  organisationId,
  period,
}: {
  organisationId: string;
  period: { from: string; to: string };
}) {
  const { data, error, reload } = usePanel<GivingPaidOut>(
    paidOutPath(organisationId, period),
  );
  return (
    <div className="dpg-paid" data-testid="giving-paid-out">
      {error === 'load' && !data ? (
        <div className="dpg-ink">
          <LoadFailed title={PAID.loadFailed} onRetry={reload} />
        </div>
      ) : (
        <Stamp
          className="dpg-white"
          label={PAID.title}
          value={
            data ? (
              <Amount minor={data.paidOutMinor} />
            ) : (
              <>
                <span aria-hidden="true">…</span>
                <span className="dp-sr">{PAID.loading}</span>
              </>
            )
          }
          change={{ text: 'Not part of the gift totals.', tone: '' }}
        />
      )}
    </div>
  );
}

/** Finance and Viewers set nothing up: they are told so, as today. */
function ReadOnlyLine({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const setsUp = SECTIONS.some(
    (section) =>
      section.shows(organisation) &&
      section.id !== 'bank' &&
      section.id !== 'settlement',
  );
  if (setsUp) return null;
  return (
    <div className="dpg-slip dpg-slip-unsure">
      <span className="dpg-slip-ic" aria-hidden="true">
        <NavIcon name="info" />
      </span>
      <p>{SETUP.readOnlyRole}</p>
    </div>
  );
}

/** The overview below the head: the trend, the breakdowns and recent gifts. */
function Overview({
  organisation,
  data,
}: {
  organisation: GivingOrganisationDetail;
  data: GivingOverview;
}) {
  // Its amounts hide with Hide balance (G2 fix round 1).
  const tally = (t: { count: number; totalMinor: string }) => (
    <AmountText text={COPY.tally(formatNaira(t.totalMinor), t.count)} />
  );
  const branches = data.byBranch ?? [];
  const topBranch = Math.max(
    1,
    ...branches.map((row) => Number(row.totalMinor)),
  );
  return (
    <>
      {data.count > 0 && (
        <>
          <h2 className="dpg-sech dp-rl">
            Giving over the <em>period</em>.
          </h2>
          <div className="dpg-card dp-rv" data-testid="giving-trend">
            <GivingBars trend={data.trend} />
            <p className="dpg-hint">{COPY.trendCaption}</p>
          </div>
          <div className="dpg-grid">
            <div className="dpg-c7 dpg-card dp-rv">
              <h3>{COPY.categoryTitle}</h3>
              <GivingRing
                rows={data.byCategory.map((row) => ({
                  key: row.categoryId,
                  name: row.name,
                  totalMinor: row.totalMinor,
                  count: row.count,
                }))}
                amount={(minor) => <Amount minor={minor} />}
              />
            </div>
            <div className="dpg-c5 dpg-card dp-rv">
              <h3>{COPY.howTitle}</h3>
              <dl className="dpg-kv">
                <div>
                  <dt>{COPY.sources.qr}</dt>
                  <dd className="money">{tally(data.bySource.qr)}</dd>
                </div>
                <div>
                  <dt>{COPY.sources.link}</dt>
                  <dd className="money">{tally(data.bySource.link)}</dd>
                </div>
                {data.byMethod && (
                  <>
                    <div>
                      <dt>{COPY.methods.card}</dt>
                      <dd className="money">{tally(data.byMethod.card)}</dd>
                    </div>
                    <div>
                      <dt>{COPY.methods.bank_transfer}</dt>
                      <dd className="money">
                        {tally(data.byMethod.bank_transfer)}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
              {!data.byMethod && organisation.plan === 'free' && (
                <p className="dpg-hint dpg-hint-gap">{COPY.methodsPro}</p>
              )}
            </div>
          </div>
          {branches.length > 0 && (
            <div
              className="dpg-card dpg-gap dp-rv"
              data-testid="giving-branches"
            >
              <h3>{COPY.branchTitle}</h3>
              <ul className="dpg-bars">
                {branches.map((row, index) => (
                  <li
                    key={row.branchId}
                    className={index === 0 ? 'dpg-top' : undefined}
                  >
                    <div>
                      <span>{row.name}</span>
                      <span className="dp-num">{tally(row)}</span>
                    </div>
                    <i
                      aria-hidden="true"
                      style={{
                        width: `${Math.max(2, Math.round((Number(row.totalMinor) / topBranch) * 100))}%`,
                      }}
                    />
                  </li>
                ))}
              </ul>
              <p className="dpg-hint dpg-hint-gap">{COPY.branchCaption}</p>
            </div>
          )}
        </>
      )}
      <h2 className="dpg-sech dp-rl">
        Recent <em>gifts</em>.
      </h2>
      {data.recent.length === 0 ? (
        <p className="dpg-empty">{COPY.recentEmpty}</p>
      ) : (
        <ul className="dpg-pills" data-testid="giving-recent">
          {data.recent.map((gift, index) => (
            <li key={gift.id}>
              <Link
                className="dpg-pill dp-rv"
                href={givingHref.gift(organisation.id, gift.id)}
                style={{ '--r': `${giftLean(index)}deg` } as CSSProperties}
              >
                <span className="dpg-pill-t">
                  <b>{gift.category}</b>
                  <small>
                    {gift.giver === 'Guest' ? COPY.guest : gift.giver} ·{' '}
                    {dateTimeOf(gift.createdAt)}
                    {gift.branch ? ` · ${gift.branch}` : ''}
                  </small>
                </span>
                <Amount minor={gift.amountMinor} className="dpg-pill-a" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * The period's bars (the reference's .dp-chart, stacked coins on ink), today's trend grouping. The
 * bars are drawn for sighted readers; every bar's day and amount is in the list a screen reader
 * hears, as today's chart keeps its table.
 */
function GivingBars({ trend }: { trend: GivingOverview['trend'] }) {
  const bars = givingChartBars(trendBars(trend));
  const [grown, setGrown] = useState(false);
  const [on, setOn] = useState<number | null>(null);
  useEffect(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setGrown(true));
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  const tip = on === null ? undefined : bars[on];
  return (
    <figure className="dpg-fig">
      <div
        className={`dp-chart dpg-chart${grown ? '' : ' dp-pre'}`}
        aria-hidden="true"
        onMouseLeave={() => setOn(null)}
      >
        <div
          className={`dp-tip${tip ? ' dp-on' : ''}`}
          style={
            tip && on !== null
              ? { left: `${((on + 0.5) / bars.length) * 100}%` }
              : undefined
          }
        >
          {tip && <AmountText text={tip.say} />}
        </div>
        {bars.map((bar, index) => (
          <span
            key={bar.key}
            className={`dp-col${bar.newest ? ' dp-hi' : ''}${on === index ? ' dp-on' : ''}${bar.wideOnly ? ' dpg-wide' : ''}`}
            onMouseEnter={() => setOn(index)}
          >
            <i
              className="dp-bar"
              style={
                {
                  '--s': bar.scale.toFixed(3),
                  transitionDelay: `${Math.min(index * 0.03, 0.6).toFixed(2)}s`,
                } as CSSProperties
              }
            />
            <span>{bar.label}</span>
          </span>
        ))}
      </div>
      <figcaption className="dp-sr">
        {COPY.trendCaption}
        <ul>
          {bars.map((bar) => (
            <li key={bar.key}>
              <AmountText text={bar.say} />
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}

/**
 * "Set up." (Giving board Q2): the calm base scene, one row per section today's page shows this
 * role, each opening its section in place. Get ready (G11) sits at the top. Verification, Plan,
 * bank and route open as poster cards (G11–G14, POSTER_SETUP_CARDS) on today's shared hooks; the
 * rest open today's section unchanged, on a card. Every section stays mounted (closed ones hidden),
 * so its reads are today's. An address naming a section (a quick action, a notice, Get ready)
 * opens it.
 */
function Setup({
  organisation,
  bank,
  onChange,
}: {
  organisation: GivingOrganisationDetail;
  bank: BankHandle;
  onChange: (next: GivingOrganisationDetail) => void;
}) {
  const shown = SECTIONS.filter((section) => section.shows(organisation));
  const ids = shown.map((section) => section.id);
  const key = ids.join(' ');
  // Opened by the address it loads with (a notice's #verification); useGivingPage scrolls to it.
  const [open, setOpen] = useState<ReadonlySet<string>>(() => {
    const target =
      typeof window === 'undefined'
        ? null
        : setupTarget(window.location.hash, ids);
    return new Set(target && target !== 'settlement' ? [target] : []);
  });
  useEffect(() => {
    const openFor = (hash: string) => {
      const target = setupTarget(hash, key.split(' '));
      if (!target || target === 'settlement') return;
      setOpen((now) => (now.has(target) ? now : new Set(now).add(target)));
      // After the section is drawn open. No smooth scroll: reduced motion holds.
      requestAnimationFrame(() =>
        document.getElementById(target)?.scrollIntoView({ block: 'start' }),
      );
    };
    const onHash = () => openFor(window.location.hash);
    // A link to the section already in the address changes nothing, so no hashchange: the click
    // opens it too.
    // So does a link to this page with a hash (the bell's notice): Next moves there without one.
    const onClick = (event: globalThis.MouseEvent) => {
      const a = (event.target as Element | null)?.closest?.('a[href]');
      if (!(a instanceof HTMLAnchorElement) || !a.hash) return;
      if (a.origin === location.origin && a.pathname === location.pathname)
        openFor(a.hash);
    };
    window.addEventListener('hashchange', onHash);
    document.addEventListener('click', onClick);
    return () => {
      window.removeEventListener('hashchange', onHash);
      document.removeEventListener('click', onClick);
    };
  }, [key]);
  if (shown.length === 0) return null;
  const toggle = (id: string) => (event: MouseEvent) => {
    event.preventDefault();
    setOpen((now) => {
      const next = new Set(now);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  return (
    <div className="dpg-base" data-testid="giving-setup">
      <h2 className="dpg-sech dpg-sech-base">
        Set <em>up</em>.
      </h2>
      {/* The owner's Get ready (board G11), above the rows until the bank's name is checked. */}
      <PosterGetReady organisation={organisation} bank={bank} />
      <div className="dpg-setup">
        {shown.map(({ id, Card }) => {
          const title = SECTION_TITLES[id];
          if (id === 'settlement')
            return (
              <section
                key={`${organisation.id}-${id}`}
                id={id}
                aria-labelledby={`${id}-title`}
                className="dpg-row"
              >
                <span className="dpg-row-t">
                  <h3 id={`${id}-title`}>{title}</h3>
                  <small>{GIVING_SETTLEMENT_COPY.navLead}</small>
                </span>
                <Link
                  className="dpg-rowlink"
                  href={settlementHref(organisation.id)}
                  data-testid="giving-settlement-link"
                >
                  {GIVING_SETTLEMENT_COPY.navLink}
                </Link>
              </section>
            );
          const isOpen = open.has(id);
          // A poster body where the board has one (POSTER_SETUP_CARDS), today’s section otherwise.
          const Poster = POSTER_SETUP_CARDS[id];
          return (
            <section
              key={`${organisation.id}-${id}`}
              id={id}
              aria-labelledby={`${id}-title`}
              className={`dpg-row${isOpen ? ' dpg-open' : ''}`}
            >
              <h3 id={`${id}-title`} className="dpg-row-h">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  aria-controls={`${id}-panel`}
                  onClick={toggle(id)}
                >
                  <span>{title}</span>
                  <NavIcon name="chev" />
                </button>
              </h3>
              <div
                id={`${id}-panel`}
                className={
                  Poster
                    ? 'dpg-panel dpgu-panel'
                    : 'dpg-panel business-section giving-section'
                }
                hidden={!isOpen}
              >
                {Poster ? (
                  <Poster
                    organisation={organisation}
                    onChange={onChange}
                    bank={bank}
                  />
                ) : (
                  <Card
                    organisation={organisation}
                    onChange={onChange}
                    bank={bank}
                  />
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** For the Hide balance render tests (G2 round 2). */
export { Overview as GivingOverviewView };
