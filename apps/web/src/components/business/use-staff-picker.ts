'use client';
import { useId, useRef, useState, useSyncExternalStore } from 'react';
import type { KeyboardEvent } from 'react';
import type { BusinessPersonMatch, StaffCard } from '@tipme/contracts';
import { searchPeople } from '@/lib/business/public-search';
import { lastAtBusiness } from '@/lib/recognition';

// The "Who served you?" logic (PR B4, board section 2), moved out of StaffPicker unchanged so the
// poster location page (public board B2, 16 Dec 2026) draws the same search, "Tip again", shift
// order, cross-location search and refusals with its own markup. Today's StaffPicker keeps its own.

// The memory changes only when this browser pays a tip, never while this page is open.
const noSubscription = () => () => {};
function rememberedTip(business: string) {
  let storage: Storage | undefined;
  try {
    storage = localStorage;
  } catch {
    storage = undefined;
  }
  return lastAtBusiness(storage, business);
}
const rememberedHandle = (business: string): string | null =>
  rememberedTip(business)?.handle.toLowerCase() ?? null;

const starts = (name: string, query: string) =>
  name.toLocaleLowerCase('en').startsWith(query.toLocaleLowerCase('en'));

export type StaffSearch =
  | { kind: 'idle' }
  | { kind: 'searching' }
  | { kind: 'found'; query: string; people: BusinessPersonMatch[] }
  | { kind: 'problem'; message: string };

export function useStaffPicker({
  business,
  people,
  qr,
}: {
  business: string;
  people: StaffCard[];
  /** The page was opened from a printed code: links keep saying so. */
  qr: boolean;
}) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<StaffSearch>({ kind: 'idle' });
  const pathOf = (locationSlug: string, handle: string) =>
    `/b/${business}/${locationSlug}/${handle}${qr ? '?src=qr' : ''}`;

  // Only what this browser kept, and only with the supporter's own opt-in (M8). Read after
  // hydration (the server has no such memory), as a string so the snapshot is stable.
  const againHandle = useSyncExternalStore(
    noSubscription,
    () => rememberedHandle(business),
    () => null,
  );
  const againAt = useSyncExternalStore(
    noSubscription,
    () => rememberedTip(business)?.at ?? null,
    () => null,
  );
  const again = againHandle
    ? (people.find((card) => card.handle.toLowerCase() === againHandle) ?? null)
    : null;

  const wanted = query.trim();
  const shown = wanted
    ? people.filter((p) => starts(p.shownName, wanted))
    : people;
  const onToday = shown.filter((person) => person.onShift);
  const others = shown.filter((person) => !person.onShift);

  const lookEverywhere = async () => {
    if (Array.from(wanted).length < 2) {
      setSearch({
        kind: 'problem',
        message: 'Type at least 2 letters of their name first.',
      });
      field.current?.focus();
      return;
    }
    setSearch({ kind: 'searching' });
    const result = await searchPeople(business, wanted);
    if (result.ok) {
      setSearch({ kind: 'found', query: wanted, people: result.people });
      return;
    }
    setSearch({
      kind: 'problem',
      message:
        result.reason === 'rate_limited'
          ? 'That was a lot of searches. Please wait a minute, then try again.'
          : result.reason === 'network'
            ? 'We couldn’t reach TipMe. Check your connection and try again.'
            : 'Something went wrong on our side. Please try again.',
    });
  };

  const onQueryChange = (value: string) => {
    setQuery(value);
    if (search.kind !== 'searching') setSearch({ kind: 'idle' });
  };

  const onQueryKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (wanted && shown.length === 0) void lookEverywhere();
    }
  };

  /** The second group's heading: "Also at" when anyone here is on shift. */
  const othersTitle = (locationName: string) =>
    onToday.length > 0 || people.some((p) => p.onShift)
      ? `Also at ${locationName}`
      : `At ${locationName}`;

  return {
    id,
    field,
    query,
    search,
    pathOf,
    again,
    /** When that tip was paid. */
    againAt,
    wanted,
    shown,
    onToday,
    others,
    othersTitle,
    lookEverywhere,
    onQueryChange,
    onQueryKeyDown,
  };
}
