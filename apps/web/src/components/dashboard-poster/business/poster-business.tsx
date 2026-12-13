'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useId, type CSSProperties, type ReactNode } from 'react';
import type {
  BusinessDetail,
  BusinessShareRow,
  BusinessStatus,
  MemberRow,
} from '@tipme/contracts';
import { BUSINESS_SECTIONS } from '@/app/dashboard/business/sections';
import { useBusinessPage } from '@/app/dashboard/business/use-business-page';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import { OwnPageCard } from '@/components/business/own-page-card';
import { VerifiedMoment } from '@/components/business/verified-moment';
import { WaitingSteps } from '@/components/business/waiting-steps';
import { Money } from '@/components/money';
import { useWebOrigin } from '@/lib/business/codes-api';
import {
  isBusinessHomePath,
  nairaBig,
  placeCards,
  placesChip,
  stampValue,
  staffRows,
  tapeWord,
  weekBig,
  weekFewerLine,
  weekNaira,
  type WeekAcross,
} from '@/lib/poster-business';
import { Chip } from '../chip';
import { useCountUp } from '../lower/use-count-up';
import { PosterSticker } from '../poster-sticker';
import { Stamp } from '../stamp';
import { Tape } from '../tape';
import { useBusinessMoment } from './moment';
import { QrCode } from './qr-code';
import { PlusIcon } from './plus-icon';
import {
  useBusinessWeekTotal,
  usePlaceCodes,
  useStaff,
  useWeekAcross,
} from './use-business-poster';

const STATUS_WORDS: Record<BusinessStatus, string> = {
  pending: 'Waiting to be verified',
  verified: 'Verified business',
  suspended: 'Paused by TipMe',
};
const STATUS_TONE: Record<BusinessStatus, 'warn' | 'ok' | 'bad'> = {
  pending: 'warn',
  verified: 'ok',
  suspended: 'bad',
};
/** The reference's lean for each place card, in turn. */
const LEANS = [-2, 1.5, -1, 2];

const sticker = (
  <PosterSticker
    kind="bell"
    style={{ top: '6%', right: '5%', '--sr': '10deg' } as CSSProperties}
  />
);

/**
 * The poster Business behind the dashboard_poster switch: the reference's #/business home on the
 * ink scene (SCREENS.md §15). Next keeps an earlier route mounted but hidden (cacheComponents), so
 * this renders nothing on any path but its own.
 */
export function PosterBusiness() {
  const path = usePathname();
  if (!isBusinessHomePath(path)) return null;
  return <BusinessHome />;
}

function Head({
  chip,
  children,
  labelled = true,
}: {
  chip: ReactNode;
  children?: ReactNode;
  /** False while loading: there is no heading yet to name the section. */
  labelled?: boolean;
}) {
  return (
    <section
      className="dpb-hd"
      aria-labelledby={labelled ? 'dpb-hi' : undefined}
    >
      {sticker}
      <div className="dp-rl dpb-chips">{chip}</div>
      {children}
    </section>
  );
}

function BusinessHome() {
  const pickerId = useId();
  const {
    roles,
    chosen,
    setChosen,
    detail,
    logo,
    account,
    accountOnly,
    signup,
    manages,
    current,
    onChange,
  } = useBusinessPage();

  if (roles === undefined)
    return (
      <div className="dp dpb" aria-busy="true">
        <Head chip={<Chip>Business</Chip>} labelled={false}>
          <p className="dp-sr" role="status">
            Loading your business
          </p>
        </Head>
      </div>
    );

  // Business is off here, or the roles read failed: today's one line, and no offer.
  if (roles === null)
    return (
      <div className="dp dpb">
        <Head chip={<Chip>Business</Chip>}>
          <h1 id="dpb-hi" className="dp-hi dp-rl">
            You don’t manage a business on TipMe.
          </h1>
          <p className="dpb-note dp-rl">
            When you do, its locations, team and codes show here.
          </p>
        </Head>
      </div>
    );

  // Nobody's business yet: the reference's create head, and today's way to create one.
  if (!current)
    return (
      <div className="dp dpb">
        <Head chip={<Chip>For teams</Chip>}>
          <h1 id="dpb-hi" className="dp-hi dp-rl">
            One QR for each place.
          </h1>
          <div className="dpb-word dp-rl">Open up.</div>
          <p className="dp-say dp-rl">
            Give every location its <em>own code</em>. Tips reach your staff.
          </p>
          <p className="dpb-note dp-rl">
            You don’t manage a business on TipMe. When you do, its locations,
            team and codes show here.
          </p>
          <div className="dp-acts dp-rl">
            <Link
              className="dp-pill dpb-pill-p"
              href="/dashboard/business/apply"
            >
              Create your business
            </Link>
          </div>
        </Head>
      </div>
    );

  const status = detail?.status ?? current.status;
  const name = detail?.name ?? current.name;
  // Today's logo tile (the uploaded logo, or the initial), beside the chip.
  const logoTile = (
    <BusinessLogoTile name={name} src={logo} className="dpb-logo" />
  );
  const statusTag = (
    <span
      className={`dpb-tag dpb-tag-${STATUS_TONE[status]}`}
      data-testid="business-status"
    >
      {STATUS_WORDS[status]}
    </span>
  );
  // Until TipMe verifies the business (or while it is paused) its location pages read only the
  // "isn't taking tips" state (M11): say so, as today's page does.
  const preview = status !== 'verified' && (
    <p className="dpb-note dp-rl" data-testid="business-preview-note">
      {status === 'suspended'
        ? `While TipMe has paused ${current.name}, `
        : `Until TipMe verifies ${current.name}, `}
      your location pages show “This business isn’t taking tips on TipMe right
      now.” to everyone, you included.
    </p>
  );
  const picker = manages.length > 1 && (
    <div className="tm-field dpb-picker">
      <label htmlFor={pickerId}>Business</label>
      <select
        id={pickerId}
        className="tm-input"
        value={chosen ?? ''}
        onChange={(event) => setChosen(event.target.value)}
      >
        {manages.map((entry) => (
          <option key={entry.businessId} value={entry.businessId}>
            {entry.name}
          </option>
        ))}
      </select>
    </div>
  );

  if (!detail)
    return (
      <div className="dp dpb">
        <Head
          chip={
            <>
              {logoTile}
              <Chip>{name}</Chip>
              {statusTag}
            </>
          }
        >
          <h1 id="dpb-hi" className="dp-hi dp-rl">
            {name}
          </h1>
          {preview}
          <p className="dpb-note dp-rl">
            Nothing to set up here yet. Your business’s locations, team and
            codes will show here.
          </p>
        </Head>
        {picker}
      </div>
    );

  return (
    <div className="dp dpb">
      <Loaded
        business={detail}
        logoTile={logoTile}
        statusTag={statusTag}
        preview={preview}
        picker={picker}
      >
        {signup && detail.you.celebrate && <VerifiedMoment business={detail} />}
        {signup && detail.status === 'pending' && (
          <WaitingSteps business={detail} email={account?.email ?? null} />
        )}
        {signup && accountOnly && detail.you.role === 'owner' && (
          <OwnPageCard businessName={detail.name} />
        )}
      </Loaded>
      {/* Today's sections, each unchanged, on the reference's cards: every change to the business
          (details, locations, managers, people, shifts, codes, shares, money) is made here. */}
      <div className="dpb-sections">
        {BUSINESS_SECTIONS.filter(
          (section) => section.needs !== 'owner' || detail.you.role === 'owner',
        ).map(({ id, title, Card }) => (
          <section
            key={id}
            id={id}
            aria-labelledby={`${id}-title`}
            className="business-section dpb-card dpb-sec"
          >
            <h2 id={`${id}-title`} className="dpb-h2">
              {title}
            </h2>
            <Card business={detail} onChange={onChange} />
          </section>
        ))}
      </div>
    </div>
  );
}

/** The head, the tape, the sign-up cards, the places and the staff, once the detail is read. */
function Loaded({
  business,
  logoTile,
  statusTag,
  preview,
  picker,
  children,
}: {
  business: BusinessDetail;
  logoTile: ReactNode;
  statusTag: ReactNode;
  preview: ReactNode;
  picker: ReactNode;
  children: ReactNode;
}) {
  // A share proposal the API took, from today's Share of tips section: the money moment.
  const { canvasRef, fire } = useBusinessMoment();
  const { members, shares } = useStaff(business, fire);
  const { week, amounts, attempt, retry } = useWeekAcross(business);
  const total = useBusinessWeekTotal(business, attempt);
  return (
    <>
      <canvas ref={canvasRef} className="dpb-burst" aria-hidden="true" />
      <Home
        business={business}
        week={week}
        naira={weekNaira(week, total)}
        retry={retry}
        shares={shares}
        logoTile={logoTile}
        statusTag={statusTag}
        preview={preview}
        picker={picker}
      />
      <div className="dpb-today">{children}</div>
      <Places business={business} />
      <Staff
        business={business}
        members={members}
        shares={shares}
        amounts={amounts}
      />
    </>
  );
}

function Home({
  business,
  week,
  naira: headline,
  retry,
  shares,
  logoTile,
  statusTag,
  preview,
  picker,
}: {
  business: BusinessDetail;
  week: WeekAcross;
  naira: string | 'loading' | null;
  retry: () => void;
  shares: BusinessShareRow[] | null | undefined;
  logoTile: ReactNode;
  statusTag: ReactNode;
  preview: ReactNode;
  picker: ReactNode;
}) {
  const origin = useWebOrigin();
  const ready = week.state === 'ready' ? week : null;
  // Money is the headline (owner, 13 Dec 2026): the business's week in naira, with the tip count
  // under it; the count alone when there is no naira to show. The count-up runs in whole naira.
  const naira = headline === 'loading' ? null : headline;
  const counted = useCountUp(
    naira !== null
      ? Number(BigInt(naira) / BigInt(100))
      : ready && headline !== 'loading'
        ? ready.total
        : null,
  );
  const big = weekBig(headline === 'loading', counted);
  const count = ready ? weekBig(false, ready.total) : null;
  const fewer = ready ? weekFewerLine(ready.fewer) : null;
  const owner = business.you.role === 'owner';
  const canPropose = Array.isArray(shares) && shares.length > 0;
  const host = origin.replace(/^https?:\/\//, '');

  return (
    <>
      <Head
        chip={
          <>
            {logoTile}
            <Chip>{placesChip(business.name, business.locations.length)}</Chip>
            {statusTag}
          </>
        }
      >
        <h1 id="dpb-hi" className="dp-hi dp-rl">
          <span className="dp-sr">{business.name}: </span>
          This week, across every place.
        </h1>
        {week.state === 'failed' ? (
          <div className="dpb-unknown" role="group" aria-label="Tips this week">
            <button type="button" className="dpb-retry" onClick={retry}>
              Couldn’t load this week. Try again
            </button>
          </div>
        ) : (
          <div
            className="dpb-big dp-rl"
            data-testid="business-week"
            aria-busy={headline === 'loading' ? true : undefined}
          >
            {naira !== null ? (
              <>
                <span className="dpb-cur">₦</span>
                <span>{nairaBig(naira, counted)}</span>
              </>
            ) : (
              <>
                <span>{big.digits}</span>
                {big.unit && <span className="dpb-unit">{big.unit}</span>}
              </>
            )}
          </div>
        )}
        {naira !== null && count && (
          <p className="dpb-count dp-rl" data-testid="business-week-count">
            {count.digits} {count.unit}
          </p>
        )}
        <p className="dp-say dp-rl">
          Tips land per location, then <em>reach your staff</em>.
        </p>
        {fewer && (
          <p className="dpb-note dp-rl" data-testid="business-week-fewer">
            {fewer}
          </p>
        )}
        {preview}
        {(canPropose || owner) && (
          <div className="dp-acts dp-rl">
            {canPropose && (
              <a className="dp-pill dpb-pill-p" href="#shares">
                Propose a split
              </a>
            )}
            {owner && (
              <a className="dp-pill dpb-pill-gw" href="#locations">
                <PlusIcon />
                Add a location
              </a>
            )}
          </div>
        )}
        {ready && ready.places.length > 0 && (
          <div className="dp-stamps dp-rv" data-testid="business-stamps">
            {ready.places.map((place, index) => (
              <Stamp
                key={place.id}
                label={`#${index + 1} ${place.name}`}
                value={stampValue(place.tips)}
                change={{ text: 'this week', tone: '' }}
              />
            ))}
          </div>
        )}
      </Head>
      <div className="dpb-tapegap">
        <Tape
          tone="black"
          angle={-2.2}
          items={[
            ...business.locations.map((location) => ({
              id: location.id,
              content: (
                <>
                  {location.name} <b>{tapeWord(location.closed)}</b>
                </>
              ),
            })),
            ...(host
              ? [{ id: 'address', content: `${host}/b/${business.slug}` }]
              : []),
          ]}
        />
      </div>
      {picker}
    </>
  );
}

/** "Your places": a clipped paper card per location, its code once TipMe has verified it. */
function Places({ business }: { business: BusinessDetail }) {
  const origin = useWebOrigin();
  const codes = usePlaceCodes(business);
  const cards = placeCards({
    businessSlug: business.slug,
    locations: business.locations,
    codes,
    origin,
  });
  const verified = business.status === 'verified';
  return (
    <>
      <h2 className="dpb-sech dpb-first dp-rl">
        Your <em>places.</em>
      </h2>
      {cards.length === 0 ? (
        <p className="dpb-note">No locations yet.</p>
      ) : (
        <ul className="dpb-grid dpb-places" data-testid="business-places">
          {cards.map((card, index) => {
            const inside = (
              <>
                {card.qr && <QrCode text={card.qr} />}
                <b>{card.name}</b>
                <small>{card.printed}</small>
                {card.closed ? (
                  <small className="dpb-locnote">Closed</small>
                ) : (
                  !verified && (
                    <small className="dpb-locnote">
                      Its code shows once TipMe verifies {business.name}.
                    </small>
                  )
                )}
              </>
            );
            const style = {
              transform: `rotate(${LEANS[index % LEANS.length]}deg)`,
            };
            return (
              <li key={card.id} className="dpb-c3 dp-rv">
                {card.href ? (
                  <a
                    className="dpb-loc dp-paper"
                    style={style}
                    href={card.href}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {inside}
                  </a>
                ) : (
                  <div className="dpb-loc dp-paper" style={style}>
                    {inside}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/**
 * "Your staff": today's team, each with the business's share of their tips where there is one,
 * and their week in naira where the insights read gives it (they share it, 3 tips or more, not
 * withheld); everyone else reads "Private" (owner, 13 Dec 2026).
 */
function Staff({
  business,
  members,
  shares,
  amounts,
}: {
  business: BusinessDetail;
  members: MemberRow[] | null | undefined;
  shares: BusinessShareRow[] | null | undefined;
  amounts: Record<string, string> | null;
}) {
  const rows =
    members && shares !== undefined
      ? staffRows(members, shares, business.locations, amounts)
      : null;
  return (
    <>
      <h2 className="dpb-sech dp-rl">
        Your <em>staff.</em>
      </h2>
      <div className="dpb-card dp-rv" data-testid="business-staff">
        <div className="dpb-cardhead">
          <span className="dpb-mute">
            {shares
              ? 'The business’s share of each person’s tips.'
              : 'Your team at every place.'}
          </span>
          <a className="dpb-link" href="#people">
            <PlusIcon />
            Add someone
          </a>
        </div>
        {members === null ? (
          <p className="dpb-empty">Your staff didn’t load.</p>
        ) : !rows ? (
          <p className="dpb-empty" role="status">
            Loading your staff
          </p>
        ) : rows.length === 0 ? (
          <p className="dpb-empty">Nobody works here on TipMe yet.</p>
        ) : (
          <ul className="dpb-rows">
            {rows.map((row) => (
              <li key={row.memberId} className="dpb-row">
                <span className="dpb-av" aria-hidden="true">
                  {row.initial}
                </span>
                <div className="dpb-txt">
                  <b>{row.name}</b>
                  {row.place && <small>{row.place}</small>}
                </div>
                {row.percent && (
                  <b className="dpb-pct dp-num">
                    <span className="dp-sr">Business share </span>
                    {row.percent}
                  </b>
                )}
                {row.tag && (
                  <span className={`dpb-tag dpb-tag-${row.tag.tone}`}>
                    {row.tag.text}
                  </span>
                )}
                {row.amount && (
                  <span
                    className={`dpb-tag dpb-tag-${row.amount === 'private' ? 'k' : 'ok'}`}
                    data-testid="business-staff-amount"
                  >
                    <span className="dp-sr">This week: </span>
                    {row.amount === 'private' ? (
                      'Private'
                    ) : (
                      <Money minor={row.amount.minor} />
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
