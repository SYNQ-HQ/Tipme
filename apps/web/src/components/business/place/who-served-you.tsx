'use client';
import { useEffect, useRef, useState } from 'react';
import type { StaffCard } from '@tipme/contracts';
import { AvatarImage } from '@/components/avatar';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { hasAvatar } from '@/lib/avatar-source';
import { lastTippedLine } from '@/lib/business/place-words';
import { useStaffPicker } from '../use-staff-picker';

/** Long enough that typing a whole name asks once. */
const PAUSE = 500;

function Row({
  person,
  href,
  small,
}: {
  person: StaffCard;
  href: string;
  small?: string | undefined;
}) {
  return (
    <a className="plc-row" href={href}>
      <span className="plc-face" aria-hidden="true">
        {person.avatarPath && hasAvatar(person.avatarPath) ? (
          <AvatarImage
            className="plc-face__img"
            src={person.avatarPath}
            name={person.shownName}
            width={104}
            height={104}
            sizes="52px"
          />
        ) : (
          Array.from(person.shownName)[0]?.toUpperCase()
        )}
      </span>
      <span>
        <b>{person.shownName}</b>
        {small && <small>{small}</small>}
      </span>
      <NavIcon name="chev" />
    </a>
  );
}

/**
 * "Who served you?" over today's logic (useStaffPicker): whoever is on today first, a search by name,
 * and the last person tipped here from this browser. A name nobody here has is looked for at the
 * business's other places by itself, once the typing stops.
 */
export function WhoServedYou({
  business,
  businessName,
  place,
  placeName,
  people,
  qr,
}: {
  business: string;
  businessName: string;
  place: string;
  placeName: string;
  people: StaffCard[];
  qr: boolean;
}) {
  const {
    id,
    field,
    query,
    search,
    pathOf,
    again,
    againAt,
    wanted,
    shown,
    onToday,
    others,
    lookEverywhere,
    onQueryChange,
    onQueryKeyDown,
  } = useStaffPicker({ business, people, qr });
  const [now] = useState(() => new Date());
  const none = shown.length === 0;
  const answered =
    search.kind === 'problem' ||
    (search.kind === 'found' && search.query === wanted);
  const look =
    none &&
    Array.from(wanted).length > 1 &&
    search.kind !== 'searching' &&
    !answered;
  const ask = useRef(lookEverywhere);
  useEffect(() => {
    ask.current = lookEverywhere;
  });
  useEffect(() => {
    if (!look) return;
    const wait = window.setTimeout(() => void ask.current(), PAUSE);
    return () => window.clearTimeout(wait);
  }, [look, wanted]);
  const found =
    search.kind === 'found' && search.query === wanted
      ? search.people.filter((person) => person.locationSlug !== place)
      : [];

  return (
    <>
      {again && (
        <section className="plc-list" data-testid="tip-again">
          <Row
            person={again}
            href={pathOf(place, again.handle)}
            small={lastTippedLine(againAt, now)}
          />
        </section>
      )}
      {people.length === 0 && (
        <section className="plc-list plc-said">
          <b>Nobody is on TipMe here yet</b>
          <p>If you know their name, you can still look for them.</p>
        </section>
      )}
      <div className="plc-search">
        <label className="sr-only" htmlFor={`${id}-search`}>
          Search a name
        </label>
        <svg
          className="dps-i"
          viewBox="0 0 24 24"
          aria-hidden="true"
          focusable="false"
        >
          <circle cx="11" cy="11" r="6.5" />
          <path d="M16 16l4.5 4.5" />
        </svg>
        <input
          id={`${id}-search`}
          ref={field}
          type="search"
          autoComplete="off"
          enterKeyHint="search"
          maxLength={30}
          placeholder="Search a name"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={onQueryKeyDown}
        />
      </div>
      {!none && (
        <section className="plc-list" aria-label={`People at ${placeName}`}>
          <ul>
            {[...onToday, ...others].map((person) => (
              <li key={person.memberId}>
                <Row
                  person={person}
                  href={pathOf(place, person.handle)}
                  small={person.onShift ? 'On today' : undefined}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
      <div role="status">
        {none && wanted !== '' && !answered && (
          <p className="plc-line">
            {Array.from(wanted).length < 2
              ? 'Type at least 2 letters.'
              : `Looking across ${businessName}…`}
          </p>
        )}
        {none && search.kind === 'problem' && (
          <p className="plc-line">{search.message}</p>
        )}
        {none && answered && search.kind === 'found' && (
          <>
            {found.length === 0 ? (
              <section className="plc-list plc-said">
                <b>Nobody here by that name</b>
                <p>Check the spelling, or ask them for their own code.</p>
              </section>
            ) : (
              <p className="plc-line">
                Not at {placeName}, but at another place of {businessName}.
              </p>
            )}
          </>
        )}
      </div>
      {none && found.length > 0 && (
        <section className="plc-list" aria-label="At other places">
          <ul>
            {found.map((person) => (
              <li key={person.memberId}>
                <Row
                  person={person}
                  href={pathOf(person.locationSlug, person.handle)}
                  small={person.locationName}
                />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
