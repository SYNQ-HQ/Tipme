'use client';
import type { StaffCard } from '@tipme/contracts';
import { AvatarImage } from '@/components/avatar';
import { hasAvatar } from '@/lib/avatar-source';
import { useStaffPicker } from '../use-staff-picker';
import { WarnIcon } from './business-poster-frame';

// "Who served you?" on the poster location page (public board B2, 16 Dec 2026): today's logic
// (useStaffPicker, shared with StaffPicker) in the board's markup. The staff are photos on paper,
// on shift first; "I don't see them" looks across every place of the business.

/** The photo the person chose to show, or their initial on purple or black. A likeness only. */
function Face({ person }: { person: StaffCard }) {
  return (
    <span className="bzp-face" aria-hidden="true">
      {person.avatarPath && hasAvatar(person.avatarPath) ? (
        <AvatarImage
          className="bzp-face__img"
          src={person.avatarPath}
          name={person.shownName}
          width={200}
          height={200}
          sizes="200px"
        />
      ) : (
        Array.from(person.shownName)[0]?.toUpperCase()
      )}
    </span>
  );
}

function Card({
  person,
  href,
  where,
}: {
  person: StaffCard;
  href: string;
  where?: string | undefined;
}) {
  return (
    <a className="bzp-pol" href={href}>
      <Face person={person} />
      <b>{person.shownName}</b>
      {where && <small>{where}</small>}
    </a>
  );
}

/** The board's three loading dots. Decoration: the words beside them say it. */
function Dots() {
  return (
    <span className="bzp-dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

export function PosterStaffPicker({
  business,
  businessName,
  location,
  locationName,
  people,
  qr,
}: {
  business: string;
  businessName: string;
  location: string;
  locationName: string;
  people: StaffCard[];
  /** The page was opened from a printed code: links keep saying so. */
  qr: boolean;
}) {
  const {
    id,
    field,
    query,
    search,
    pathOf,
    again,
    wanted,
    shown,
    onToday,
    others,
    othersTitle,
    lookEverywhere,
    onQueryChange,
    onQueryKeyDown,
  } = useStaffPicker({ business, people, qr });

  const grid = (cards: StaffCard[]) => (
    <ul className="bzp-staff" role="list">
      {cards.map((person) => (
        <li key={person.memberId}>
          <Card person={person} href={pathOf(location, person.handle)} />
        </li>
      ))}
    </ul>
  );
  const searching = search.kind === 'searching';

  return (
    <>
      {again && (
        <a
          className="bzp-again"
          href={pathOf(location, again.handle)}
          data-testid="tip-again"
        >
          <Face person={again} />
          <span>
            <b>Tip {again.shownName} again</b>
            <span>Remembered on this phone, from your last tip here.</span>
          </span>
        </a>
      )}
      {people.length === 0 && (
        <div className="bzp-empty">
          <b>Nobody here is taking tips on TipMe yet.</b>
          <span>If you know their name, you can still look for them.</span>
        </div>
      )}
      <div className="bzp-search">
        <label htmlFor={`${id}-search`}>Search a name</label>
        <input
          id={`${id}-search`}
          ref={field}
          className="bzp-inp"
          type="search"
          autoComplete="off"
          enterKeyHint="search"
          maxLength={30}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={onQueryKeyDown}
        />
      </div>
      {onToday.length > 0 && (
        <section aria-labelledby={`${id}-today`}>
          <h2 id={`${id}-today`}>On today</h2>
          {grid(onToday)}
        </section>
      )}
      {others.length > 0 && (
        <section aria-labelledby={`${id}-others`}>
          <h2 id={`${id}-others`}>{othersTitle(locationName)}</h2>
          {grid(others)}
        </section>
      )}
      {people.length > 0 && wanted && shown.length === 0 && (
        <p className="bzp-line">
          Nobody here by that name takes tips on TipMe.
        </p>
      )}
      <div className="bzp-more">
        <button
          type="button"
          className="bzp-pill bzp-pill--ol"
          disabled={searching}
          aria-busy={searching}
          onClick={() => void lookEverywhere()}
        >
          {searching && <Dots />}I don’t see them
        </button>
        {searching && (
          <p className="bzp-line" role="status">
            <Dots />
            Looking across {businessName}…
          </p>
        )}
        {search.kind === 'problem' && (
          <p className="bzp-line bzp-line--bad" role="alert">
            <WarnIcon />
            {search.message}
          </p>
        )}
        {search.kind === 'found' &&
          (search.people.length === 0 ? (
            <p className="bzp-line" role="status">
              Nobody at {businessName} called “{search.query}” takes tips on
              TipMe yet.
            </p>
          ) : (
            <section className="bzp-found" aria-labelledby={`${id}-found`}>
              <p className="bzp-line" role="status" id={`${id}-found`}>
                {search.people.length === 1
                  ? `1 person at ${businessName}`
                  : `${search.people.length} people at ${businessName}`}
              </p>
              <ul className="bzp-staff" role="list">
                {search.people.map((person) => (
                  <li key={person.memberId}>
                    <Card
                      person={person}
                      href={pathOf(person.locationSlug, person.handle)}
                      where={
                        person.locationSlug === location
                          ? undefined
                          : `at ${person.locationName}`
                      }
                    />
                  </li>
                ))}
              </ul>
            </section>
          ))}
      </div>
    </>
  );
}
