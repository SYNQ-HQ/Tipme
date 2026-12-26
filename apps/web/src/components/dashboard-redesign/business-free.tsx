'use client';
import { useId, useState } from 'react';
import type {
  BusinessDetail,
  BusinessFreeLimits,
  MemberRow,
} from '@tipme/contracts';
import { saveFreeLimits } from '@/lib/business/setup-api';
import {
  freeChoiceProblem,
  pickLine,
  startingPick,
  togglePick,
} from '@/lib/redesign-business';
import { Main, Problem, SetSheet } from './settings-parts';

/** Who takes tips while the business is on Free: one place, and the people there Free covers. */
export function FreeChoiceSheet({
  business,
  free,
  members,
  onClose,
  onSaved,
}: {
  business: BusinessDetail;
  free: BusinessFreeLimits;
  members: MemberRow[];
  onClose: () => void;
  onSaved: (next: BusinessDetail) => void;
}) {
  const id = useId();
  // Owners take no spot, so the API lists them neither as covered nor as paused.
  const staff = members.filter((person) =>
    [...free.memberIds, ...free.pausedMemberIds].includes(person.memberId),
  );
  const places = business.locations.filter((place) => !place.closed);
  const [placeId, setPlaceId] = useState(
    free.locationId ?? places[0]?.id ?? '',
  );
  const [picked, setPicked] = useState(() =>
    startingPick(free, placeId, staff),
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const here = staff.filter((person) => person.locationId === placeId);
  const full = picked.length >= free.staffLimit;
  const save = async () => {
    if (busy || picked.length === 0) return;
    setBusy(true);
    setProblem('');
    const result = await saveFreeLimits(business.id, {
      locationId: placeId,
      memberIds: picked,
    });
    setBusy(false);
    if (result.ok) onSaved(result.data);
    else setProblem(freeChoiceProblem(result.code, result.availableFrom));
  };
  return (
    <SetSheet title="Who takes tips on Free?" busy={busy} onClose={onClose}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <fieldset className="dr-choices">
          <legend>At which place</legend>
          {places.map((place) => (
            <label key={place.id}>
              <input
                type="radio"
                name={`${id}-place`}
                checked={placeId === place.id}
                onChange={() => {
                  setPlaceId(place.id);
                  setPicked(startingPick(free, place.id, staff));
                  setProblem('');
                }}
              />
              {place.name}
            </label>
          ))}
        </fieldset>
        <fieldset className="dr-choices">
          <legend>
            Up to {free.staffLimit}{' '}
            {free.staffLimit === 1 ? 'person' : 'people'}
          </legend>
          {here.map((person) => {
            const on = picked.includes(person.memberId);
            return (
              <label key={person.memberId} data-off={!on && full}>
                <input
                  type="checkbox"
                  checked={on}
                  disabled={!on && full}
                  onChange={() => {
                    setPicked(
                      togglePick(picked, person.memberId, free.staffLimit),
                    );
                    setProblem('');
                  }}
                />
                {person.shownName}
              </label>
            );
          })}
          {here.length === 0 && (
            <p className="dr-soft">Nobody works here on TipMe yet.</p>
          )}
        </fieldset>
        <p role="status">
          <b>
            {picked.length} of {free.staffLimit} chosen
          </b>
        </p>
        <p className="dr-soft">{pickLine(free)}</p>
        <Problem text={problem} />
        <Main busy={busy} disabled={picked.length === 0}>
          Save
        </Main>
      </form>
    </SetSheet>
  );
}
