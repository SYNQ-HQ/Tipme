import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BUSINESS_NOTE_TAGS,
  type BusinessDetail,
  type BusinessNoteView,
  type BusinessWeek,
  type LocationInsights,
  type MemberWeek,
} from '@tipme/contracts';
import {
  loadBusinessNotes,
  loadBusinessWeek,
  loadInsights,
} from '@/lib/business/insights-api';
import { useBusinessRevision } from '@/lib/business/use-business-live';
import { weekAcross } from '@/lib/poster-business';

export interface WeekRead {
  week: string;
  /** By place. */
  tips: Record<string, LocationInsights>;
  /** By place; null where they didn't load. */
  notes: Record<string, BusinessNoteView[] | null>;
  /** The naira; null when it didn't load. */
  money: BusinessWeek | null;
}

/**
 * One week of a business at every place, read together; undefined while it loads, null when it didn't. No
 * week: nothing is read.
 */
export function useWeek(business: BusinessDetail, week: string | null) {
  const { id } = business;
  const places = business.locations.map((place) => place.id).join(',');
  const key = `${id}|${week}|${places}`;
  const [loaded, setLoaded] = useState<{
    key: string;
    read: WeekRead | null;
  } | null>(null);
  const revision = useBusinessRevision();
  const latest = useRef(key);
  const reload = useCallback(async () => {
    if (week === null) return;
    const at = places ? places.split(',') : [];
    const [money, each] = await Promise.all([
      loadBusinessWeek(id, week),
      Promise.all(
        at.map((place) =>
          Promise.all([
            loadInsights(id, place, week),
            loadBusinessNotes(id, place, week),
          ]),
        ),
      ),
    ]);
    if (latest.current !== key) return;
    const read: WeekRead = {
      week,
      tips: {},
      notes: {},
      money: money.ok ? money.data : null,
    };
    let all = true;
    at.forEach((place, i) => {
      const [tips, notes] = each[i]!;
      if (tips.ok) read.tips[place] = tips.data;
      else all = false;
      read.notes[place] = notes.ok ? notes.data : null;
    });
    setLoaded((shown) => {
      // Read again and failed: what is shown stays.
      if (!all)
        return shown?.key === key && shown.read ? shown : { key, read: null };
      return { key, read };
    });
  }, [id, week, places, key]);
  useEffect(() => {
    latest.current = key;
    void reload();
  }, [reload, key, revision]);
  return { read: loaded?.key === key ? loaded.read : undefined, reload };
}
export type Week = ReturnType<typeof useWeek>;

/** One week's naira by itself, to stand beside another's; null until it is read, and when it can't be. */
export function useWeekMoney(id: string, week: string): BusinessWeek | null {
  const [money, setMoney] = useState<BusinessWeek | null>(null);
  useEffect(() => {
    let on = true;
    void loadBusinessWeek(id, week).then((answer) => {
      if (on) setMoney(answer.ok ? answer.data : null);
    });
    return () => {
      on = false;
    };
  }, [id, week]);
  return money?.week === week ? money : null;
}

/** The places' counts added up, as the website adds them. */
export function placesOf(business: BusinessDetail, read: WeekRead) {
  const across = weekAcross(
    business.locations.map(({ id, name }) => ({
      id,
      name,
      tips: read.tips[id]?.tips ?? null,
    })),
  );
  return across.state === 'ready'
    ? across
    : { state: 'ready' as const, total: 0, fewer: 0, places: [] };
}
export const nairaOf = (
  shown: BusinessWeek['total'] | BusinessWeek['places'][number]['amount'] = {
    hidden: true,
  },
): string | null => ('totalMinor' in shown ? shown.totalMinor : null);

export type PlaceNote = BusinessNoteView & { place: string };
/** Everything customers wrote that week, the newest first; null when none of it loaded. */
export function notesOf(
  business: BusinessDetail,
  read: WeekRead,
): PlaceNote[] | null {
  const lists = business.locations.map((place) =>
    read.notes[place.id]?.map((note) => ({ ...note, place: place.name })),
  );
  if (lists.length > 0 && lists.every((list) => !list)) return null;
  return lists
    .flatMap((list) => list ?? [])
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** What customers said most about this person; words only, as any count under 3 is never shown. */
export function saidMost(person: MemberWeek): string {
  const rank = (id: (typeof BUSINESS_NOTE_TAGS)[number]['id']) => {
    // A tag this app knows and the API doesn't yet counts as never said.
    const shown: MemberWeek['tags'][typeof id] | undefined = person.tags[id];
    return !shown ? 0 : 'n' in shown ? shown.n : 1;
  };
  const [top] = [...BUSINESS_NOTE_TAGS].sort((a, b) => rank(b.id) - rank(a.id));
  return top && rank(top.id) > 0 ? top.label : '–';
}
