'use client';
import { useCallback, useEffect, useState } from 'react';
import type {
  BusinessDetail,
  BusinessShareRow,
  LocationInsights,
  BusinessWeek,
  MemberRow,
} from '@tipme/contracts';
import { loadBusinessCodes } from '@/lib/business/codes-api';
import {
  currentWeek,
  loadBusinessWeek,
  loadInsights,
} from '@/lib/business/insights-api';
import { loadMembers } from '@/lib/business/members-api';
import { loadBusinessShares } from '@/lib/business/shares-api';
import {
  useBusinessLive,
  useBusinessRevision,
} from '@/lib/business/use-business-live';
import { SHARES_CHANGED, type SharesChange } from '@/lib/business/shares-event';
import {
  keepShownWeek,
  staffAmounts,
  weekAcross,
  type WeekAcross,
} from '@/lib/poster-business';

// The poster Business's reads: today's own calls (insights, codes, members, shares), read only.
// Nothing here writes; every change still happens in today's sections below the head.

/**
 * This week across every place the person can see (a location manager sees one): today's
 * insights read once per location, added up by weekAcross(), and each sharing person's amount
 * from the same reads (staffAmounts). Re-read on `business.changed`.
 */
export function useWeekAcross(business: BusinessDetail): {
  week: WeekAcross;
  amounts: Record<string, string> | null;
  attempt: number;
  retry: () => void;
} {
  const [attempt, setAttempt] = useState(0);
  const week = currentWeek();
  const key = `${business.id}|${week}|${attempt}|${business.locations
    .map((location) => location.id)
    .join(',')}`;
  const [loaded, setLoaded] = useState<{
    key: string;
    tips: Record<string, LocationInsights | null>;
  } | null>(null);
  const revision = useBusinessRevision();
  useEffect(() => {
    let live = true;
    const tips: Record<string, LocationInsights | null> = {};
    void Promise.all(
      business.locations.map((location) =>
        loadInsights(business.id, location.id, week).then((result) => {
          tips[location.id] = result.ok ? result.data : null;
        }),
      ),
    ).then(() => {
      // Today's rule: a failed live re-read keeps what is shown; only a first read fails.
      if (live)
        setLoaded((shown) => keepShownWeek(shown, { key, tips }, revision > 0));
    });
    return () => {
      live = false;
    };
    // `key` carries the business, the week, the attempt and the locations.
  }, [key, revision]);
  const reads = business.locations.map((location) =>
    loaded?.key === key ? loaded.tips[location.id] : undefined,
  );
  return {
    week: weekAcross(
      business.locations.map((location, index) => {
        const read = reads[index];
        return {
          id: location.id,
          name: location.name,
          tips: read ? read.tips : read,
        };
      }),
    ),
    amounts: staffAmounts(reads),
    attempt,
    retry: () => setAttempt((n) => n + 1),
  };
}

/**
 * The business's week in naira, and each place's (owner, 13 Dec 2026): the week read, `undefined`
 * while it loads, null when it failed. A failed live re-read keeps what is shown, as the places'
 * week does.
 */
export function useBusinessWeek(
  business: BusinessDetail,
  attempt: number,
): BusinessWeek | null | undefined {
  const week = currentWeek();
  const key = `${business.id}|${week}|${attempt}`;
  const [loaded, setLoaded] = useState<{
    key: string;
    data: BusinessWeek | null;
  } | null>(null);
  const revision = useBusinessRevision();
  useEffect(() => {
    let live = true;
    void loadBusinessWeek(business.id, week).then((result) => {
      if (!live) return;
      const data = result.ok ? result.data : null;
      setLoaded((shown) =>
        data === null && revision > 0 && shown?.key === key
          ? shown
          : { key, data },
      );
    });
    return () => {
      live = false;
    };
  }, [business.id, week, key, revision]);
  return loaded?.key === key ? loaded.data : undefined;
}

/**
 * Each open location's code path (location id → path), from today's codes read. Null until it
 * answers, and always null before TipMe verifies the business: no code is drawn then (M12).
 */
export function usePlaceCodes(
  business: BusinessDetail,
): Record<string, string> | null {
  const verified = business.status === 'verified';
  const [loaded, setLoaded] = useState<{
    id: string;
    codes: Record<string, string> | null;
  } | null>(null);
  const revision = useBusinessRevision();
  useEffect(() => {
    if (!verified) return;
    let live = true;
    void loadBusinessCodes(business.id).then((answer) => {
      if (!live) return;
      setLoaded({
        id: business.id,
        codes:
          answer.state === 'ready'
            ? Object.fromEntries(
                answer.codes.location.map((entry) => [
                  entry.locationId,
                  entry.path,
                ]),
              )
            : null,
      });
    });
    return () => {
      live = false;
    };
  }, [business.id, verified, revision]);
  return verified && loaded?.id === business.id ? loaded.codes : null;
}

/**
 * The team (today's members read) and each person's share (today's shares read). `undefined`
 * while loading; members null when the read failed, shares null while sharing isn't open.
 */
export function useStaff(
  business: BusinessDetail,
  onProposed?: () => void,
): {
  members: MemberRow[] | null | undefined;
  shares: BusinessShareRow[] | null | undefined;
  reload: () => void;
} {
  const [loaded, setLoaded] = useState<{
    id: string;
    members?: MemberRow[] | null;
    shares?: BusinessShareRow[] | null;
  } | null>(null);
  const reload = useCallback(() => {
    const id = business.id;
    void loadMembers(id).then((result) =>
      setLoaded((now) => ({
        ...(now?.id === id ? now : { id }),
        members: result.ok ? result.data : null,
      })),
    );
    void loadBusinessShares(id).then((result) =>
      setLoaded((now) => ({
        ...(now?.id === id ? now : { id }),
        shares: result.ok && Array.isArray(result.data) ? result.data : null,
      })),
    );
  }, [business.id]);
  useEffect(reload, [reload]);
  useBusinessLive(reload);
  // A share change made in today's Share of tips section below: re-read, and mark a proposal sent
  // with the moment (owner, 13 Dec 2026).
  useEffect(() => {
    const changed = (event: Event) => {
      reload();
      if ((event as CustomEvent<SharesChange>).detail?.kind === 'proposed')
        onProposed?.();
    };
    window.addEventListener(SHARES_CHANGED, changed);
    return () => window.removeEventListener(SHARES_CHANGED, changed);
  }, [reload, onProposed]);
  const mine = loaded?.id === business.id ? loaded : null;
  return { members: mine?.members, shares: mine?.shares, reload };
}
