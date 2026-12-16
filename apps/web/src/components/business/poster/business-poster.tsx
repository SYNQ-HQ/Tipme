import type { CSSProperties, ReactNode } from 'react';
import Link from 'next/link';
import type {
  PublicBusiness,
  PublicLocation,
  PublicStaffTipPage,
} from '@tipme/contracts';
import {
  BusinessPosterFrame,
  ChevronIcon,
  PinIcon,
  PosterAsk,
  PosterColumns,
  PosterFoot,
  PosterName,
  PosterTile,
  PosterVerified,
} from './business-poster-frame';
import { PosterManagerNote } from './poster-manager-note';
import { PosterStaffPicker } from './poster-staff-picker';

// The poster business pages (the public pages board B1–B3, approved 16 Dec 2026), behind the
// dashboard_poster switch. Each takes exactly what today's page read and links to exactly where
// today's page links: only the markup and look are the board's.

/** B1, the business: pick the place you are at (two or more open places; one redirects first). */
export function PosterBusinessHome({ page }: { page: PublicBusiness }) {
  const { slug, name, logoPath } = page.business;
  const count = page.locations.length;
  return (
    <BusinessPosterFrame label="places">
      <PosterColumns
        side={
          <section className="bzp-hd" data-testid="business-header">
            <PosterManagerNote business={slug} shown="places" />
            <PosterTile name={name} logoPath={logoPath} />
            <PosterVerified />
            <PosterName
              name={name}
              line={`${count} ${count === 1 ? 'place' : 'places'}`}
            />
            <PosterAsk
              ask="Where are you?"
              rest="Pick the place to see who’s working there and tip them. The tip goes to them."
            />
          </section>
        }
      >
        <nav aria-label="Places">
          <ul className="bzp-places">
            {page.locations.map((location) => (
              <li key={location.slug}>
                <Link
                  className="bzp-place"
                  href={`/b/${slug}/${location.slug}`}
                >
                  <span className="bzp-pin">
                    <PinIcon />
                  </span>
                  <span className="bzp-place__w">
                    <b>{location.name}</b>
                    <span>{location.address}</span>
                  </span>
                  <ChevronIcon />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <PosterFoot />
      </PosterColumns>
    </BusinessPosterFrame>
  );
}

/** B2, a location: who served you? */
export function PosterLocation({
  page,
  qr,
}: {
  page: PublicLocation;
  qr: boolean;
}) {
  const { business, location, people } = page;
  const onToday = people.some((person) => person.onShift);
  return (
    <BusinessPosterFrame label="location">
      <PosterColumns
        side={
          <section className="bzp-hd" data-testid="business-header">
            <PosterTile name={business.name} logoPath={business.logoPath} />
            <PosterVerified />
            <PosterName
              name={business.name}
              line={onToday ? `${location.name} · on today` : location.name}
            />
            <PosterAsk
              ask="Who served you?"
              rest="Tap their name to tip them. The tip goes to them."
            />
          </section>
        }
      >
        <PosterStaffPicker
          business={business.slug}
          businessName={business.name}
          location={location.slug}
          locationName={location.name}
          people={people}
          qr={qr}
        />
        <PosterFoot />
      </PosterColumns>
    </BusinessPosterFrame>
  );
}

/**
 * B3, a person at a business: their first name huge, the business under it, and today's tip panel
 * beside it (`panel`: the very same AppreciationForm, TippingOpensSoon or TipsNotReady today's page
 * renders, with the same props). The panel keeps today's classes, so the form's sticky and phone
 * Tip bar behaviour (globals.css, appreciation-form.tsx) is unchanged; business-poster.css restyles it.
 */
export function PosterStaff({
  page,
  panel,
  someoneElseHref,
}: {
  page: PublicStaffTipPage;
  panel: ReactNode;
  someoneElseHref: string;
}) {
  const { business, location, person } = page;
  const firstName = person.shownName;
  return (
    <BusinessPosterFrame label="staff" profilePage>
      <PosterColumns
        side={
          <section className="bzp-hd" aria-label="Who you are tipping">
            <div className="bzp-who" data-testid="business-header">
              <PosterTile name={business.name} logoPath={business.logoPath} />
              <div className="bzp-who__n">
                <b>{business.name}</b>
                <span>
                  {person.onShift
                    ? `${location.name} · on today`
                    : location.name}
                </span>
              </div>
            </div>
            <PosterVerified />
            <h1
              className="bzp-word"
              style={{ '--n': Array.from(firstName).length } as CSSProperties}
            >
              {firstName}
              <span className="sr-only"> at {business.name}</span>
            </h1>
            <p className="bzp-ask bzp-ask--at">
              at <em>{business.name}</em>
            </p>
          </section>
        }
      >
        <aside
          className="profile-composer tip-instrument bzp-panel"
          aria-label={`Tip ${firstName}`}
          data-tip-panel
        >
          {panel}
        </aside>
        <PosterFoot
          before={
            <Link href={someoneElseHref}>Someone else at {location.name}</Link>
          }
        />
      </PosterColumns>
    </BusinessPosterFrame>
  );
}
