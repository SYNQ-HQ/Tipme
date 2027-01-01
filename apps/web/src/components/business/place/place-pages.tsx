import type { CSSProperties, ReactNode } from 'react';
import Link from 'next/link';
import {
  businessColourHex,
  openLine,
  type PublicBusiness,
  type PublicLocation,
  type PublicLook,
  type PublicStaffTipPage,
} from '@tipme/contracts';
import { Wordmark } from '@/components/brand';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { HeartButton } from '@/components/dashboard-redesign/heart-button';
import {
  API_ORIGIN,
  businessLogoSource,
  businessPictureSource,
} from '@/lib/avatar-source';
import { BusinessLogoTile } from '../business-logo-tile';
import { PlaceManagerNote } from './manager-note';
import { PlaceBand } from './place-band';
import { PlaceStyles } from './place-styles';
import { WhoServedYou } from './who-served-you';

// What a customer sees at a business (approved on the review board, 24 Dec 2026), behind the
// public_redesign switch: /b/<business> asks where they are, /b/<business>/<place> who served
// them. Each takes exactly what today's page read and links to exactly where it links.

/** Every one of these pages: the logo alone at the top, the page, the legal links at the foot. */
function Frame({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <PlaceStyles />
      <header className="plc-head">
        <Link href="/" className="plc-logo" aria-label="TipMe home">
          <Wordmark className="plc-mark" label={null} />
        </Link>
      </header>
      <main id="main" tabIndex={-1} className="plc" data-place={label}>
        {children}
        <footer className="plc-foot">
          <Link href="/legal/privacy">Privacy</Link>
          <Link href="/legal/terms">Terms</Link>
        </footer>
      </main>
    </>
  );
}

/** Its own colour, where a page draws initials. */
const own = (look: PublicLook | undefined) =>
  look && ({ '--plc-own': businessColourHex(look.colour) } as CSSProperties);

function Top({
  business,
  ask,
  where,
  look,
  picture,
  open,
  welcome,
}: {
  business: PublicLocation['business'];
  ask: string;
  where: string;
  /** Business Pro's own look (ADR-0029): without one or a picture there is no band. */
  look?: PublicLook | undefined;
  picture?: string | undefined;
  /** "Open until 22:00". */
  open?: string | null;
  welcome?: string | undefined;
}) {
  return (
    <header className="plc-top" data-testid="business-header">
      {(look || picture) && (
        <PlaceBand
          first
          colour={look?.colour ?? 'purple'}
          src={businessPictureSource(picture, API_ORIGIN)}
        />
      )}
      <BusinessLogoTile
        name={business.name}
        src={businessLogoSource(business.logoPath, API_ORIGIN)}
        className="plc-tile"
      />
      <h1>{ask}</h1>
      <p>{where}</p>
      {/* What TipMe checked, never "approved" or "licensed" (M10). */}
      <p className="plc-ver" data-testid="business-verified">
        <NavIcon name="check" />
        Verified business
        <span className="sr-only">
          . TipMe checked this business’s name, address and contact when it
          joined.
        </span>
      </p>
      {open && <p className="plc-open">{open}</p>}
      {welcome && <p className="plc-welcome">{welcome}</p>}
    </header>
  );
}

export function WhereAreYou({
  page,
  qr,
}: {
  page: PublicBusiness;
  qr: string;
}) {
  const { business, locations, look } = page;
  const pictured = look ?? locations.find((place) => place.photoPath);
  return (
    <Frame label="places">
      <div className="plc-in">
        <PlaceManagerNote business={business.slug} shown="places" />
        <Top
          business={business}
          ask="Where are you?"
          where={business.name}
          look={look}
          picture={look?.coverPath}
        />
        <nav aria-label="Places" className="plc-list">
          <ul>
            {locations.map((place) => (
              <li key={place.slug}>
                <Link
                  className="plc-row"
                  href={`/b/${business.slug}/${place.slug}${qr}`}
                >
                  {pictured && (
                    <PlaceBand
                      colour={look?.colour ?? 'purple'}
                      src={businessPictureSource(
                        place.photoPath ?? look?.coverPath,
                        API_ORIGIN,
                        true,
                      )}
                    />
                  )}
                  <span>
                    <b>{place.name}</b>
                    <small>{place.address}</small>
                  </span>
                  <NavIcon name="chev" />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </Frame>
  );
}

export function PlacePage({
  page,
  qr,
  otherPlaces,
}: {
  page: PublicLocation;
  /** "?src=qr" when it was opened from a printed code: links keep saying so. */
  qr: string;
  /** The business has more than this one open place. */
  otherPlaces: boolean;
}) {
  const { business, location, people, look } = page;
  return (
    <Frame label="location">
      <div className="plc-in" style={own(look)}>
        <Top
          business={business}
          ask="Who served you?"
          where={`${business.name}, ${location.name}`}
          look={look}
          picture={location.photoPath ?? look?.coverPath}
          open={openLine(location.hours ?? null, new Date())}
          welcome={look?.welcome}
        />
        <WhoServedYou
          business={business.slug}
          businessName={business.name}
          place={location.slug}
          placeName={location.name}
          people={people}
          qr={qr !== ''}
        />
        {otherPlaces && (
          <p className="plc-else">
            <Link href={`/b/${business.slug}${qr}`}>
              Not at {location.name}?
            </Link>
          </p>
        )}
      </div>
    </Frame>
  );
}

function Quiet({
  label,
  title,
  words,
  heart = true,
  note,
  children,
}: {
  label: string;
  title: string;
  words: string;
  heart?: boolean;
  note?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Frame label={label}>
      {note && <div className="plc-in">{note}</div>}
      <section className="plc-quiet">
        {heart && <HeartButton mood="wonder" />}
        <h1>{title}</h1>
        <p>{words}</p>
        {children && <div className="plc-acts">{children}</div>}
      </section>
    </Frame>
  );
}

/** Unknown, waiting, paused or closed: one screen for every reason, so nothing is revealed (M11). */
export function NotTakingTips({
  business,
  otherPlaces,
}: {
  business: string;
  /** Only this place takes no tips now: where the others are. */
  otherPlaces?: string | undefined;
}) {
  return (
    <Quiet
      label="unavailable"
      title={`This ${otherPlaces ? 'place' : 'business'} isn’t taking tips right now`}
      words="Ask a member of staff for another way to thank them."
      note={<PlaceManagerNote business={business} shown="unavailable" />}
    >
      {otherPlaces && (
        <Link className="plc-btn" href={otherPlaces}>
          See the other places
        </Link>
      )}
    </Quiet>
  );
}

/** Tips to this person there are paused. Never says why. */
export function PersonNotTakingTips({
  page,
  someoneElse,
}: {
  page: PublicStaffTipPage;
  someoneElse: string;
}) {
  return (
    <Quiet
      label="person-paused"
      title={`${page.person.shownName} isn’t taking tips here right now`}
      words={`You can still tip someone else at ${page.business.name}.`}
    >
      <Link className="plc-btn" href={someoneElse}>
        See who’s here
      </Link>
    </Quiet>
  );
}

/** A plain link, so it works without scripts and asks again with a full load. */
export function PlaceDidNotLoad({ href }: { href: string }) {
  return (
    <Quiet
      label="unreachable"
      heart={false}
      title="That didn’t load"
      words="Check your connection and try again."
    >
      <a className="plc-btn" href={href}>
        Try again
      </a>
    </Quiet>
  );
}
