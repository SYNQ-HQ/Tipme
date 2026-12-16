'use client';
import type { StaffCard } from '@tipme/contracts';
import { Button, EmptySlip, InputField, StateLine } from '@tipme/ui';
import { AvatarImage } from '@/components/avatar';
import { hasAvatar } from '@/lib/avatar-source';
import { useStaffPicker } from './use-staff-picker';

// PR B4, board section 2: pick the person who served you. A grid of first names and the photos
// people chose to show; on shift first. "I don't see them" looks across the whole business. The
// logic lives in useStaffPicker (shared with the poster page, board B2); this is today's markup.

function PersonFace({ person }: { person: StaffCard }) {
  if (person.avatarPath && hasAvatar(person.avatarPath))
    return (
      <AvatarImage
        className="staff-card__face"
        src={person.avatarPath}
        name={person.shownName}
        width={56}
        height={56}
        sizes="56px"
      />
    );
  return (
    <span className="staff-card__face staff-card__face--initial">
      {Array.from(person.shownName)[0]?.toUpperCase()}
    </span>
  );
}

function PersonLink({
  person,
  href,
  where,
}: {
  person: StaffCard;
  href: string;
  where?: string;
}) {
  return (
    <a className="staff-card" href={href}>
      {/* The name says who; the picture is a likeness, not a second label. */}
      <span className="staff-card__picture" aria-hidden="true">
        <PersonFace person={person} />
      </span>
      <span className="staff-card__name">{person.shownName}</span>
      {where && <span className="staff-card__where">{where}</span>}
    </a>
  );
}

export function StaffPicker({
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
    <ul className="staff-grid" role="list">
      {cards.map((person) => (
        <li key={person.memberId}>
          <PersonLink person={person} href={pathOf(location, person.handle)} />
        </li>
      ))}
    </ul>
  );

  return (
    <div className="staff-picker">
      {again && (
        <a
          className="staff-again"
          href={pathOf(location, again.handle)}
          data-testid="tip-again"
        >
          <span className="staff-card__picture" aria-hidden="true">
            <PersonFace person={again} />
          </span>
          <span className="staff-again__words">
            <span className="staff-again__title">
              Tip {again.shownName} again
            </span>
            <span className="staff-again__hint">
              Remembered on this phone, from your last tip here.
            </span>
          </span>
        </a>
      )}
      {people.length === 0 ? (
        <EmptySlip title="Nobody here is taking tips on TipMe yet.">
          <p>If you know their name, you can still look for them.</p>
        </EmptySlip>
      ) : null}
      <InputField
        id={`${id}-search`}
        ref={field}
        label="Search a name"
        type="search"
        autoComplete="off"
        enterKeyHint="search"
        maxLength={30}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={onQueryKeyDown}
      />
      {onToday.length > 0 && (
        <section aria-labelledby={`${id}-today`}>
          <h2 className="staff-section__title" id={`${id}-today`}>
            On today
          </h2>
          {grid(onToday)}
        </section>
      )}
      {others.length > 0 && (
        <section aria-labelledby={`${id}-others`}>
          <h2 className="staff-section__title" id={`${id}-others`}>
            {othersTitle(locationName)}
          </h2>
          {grid(others)}
        </section>
      )}
      {people.length > 0 && wanted && shown.length === 0 && (
        <p className="staff-picker__none">
          Nobody here by that name takes tips on TipMe.
        </p>
      )}
      <div className="staff-picker__more">
        <Button
          variant="quiet"
          className="staff-picker__look"
          disabled={search.kind === 'searching'}
          onClick={() => void lookEverywhere()}
        >
          I don’t see them
        </Button>
        {search.kind === 'searching' && (
          <StateLine tone="status">Looking across {businessName}…</StateLine>
        )}
        {search.kind === 'problem' && (
          <StateLine tone="error">{search.message}</StateLine>
        )}
        {search.kind === 'found' &&
          (search.people.length === 0 ? (
            <StateLine tone="status">
              Nobody at {businessName} called “{search.query}” takes tips on
              TipMe yet.
            </StateLine>
          ) : (
            <section aria-labelledby={`${id}-found`}>
              <StateLine tone="status">
                <span id={`${id}-found`}>
                  {search.people.length === 1
                    ? `1 person at ${businessName}`
                    : `${search.people.length} people at ${businessName}`}
                </span>
              </StateLine>
              <ul className="staff-grid" role="list">
                {search.people.map((person) => (
                  <li key={person.memberId}>
                    <PersonLink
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
    </div>
  );
}
