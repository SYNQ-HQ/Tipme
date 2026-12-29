'use client';
import { useEffect, useState } from 'react';
import type {
  GivingCategoryRow,
  GivingOrganisationDetail,
} from '@tipme/contracts';
import { giftsPath } from '@/lib/giving/dashboard-api';
import { loadOwnRoute } from '@/lib/giving/giving-route-api';
import { listGivingAdmins, listGivingCategories } from '@/lib/giving/setup-api';
import { routeTold } from '@/lib/redesign-giving-details';
import { apiFetch, type SessionResult } from '@/lib/session-client';

/** Read once for this organisation; null until it answers, and when it can't. */
export function useOnce<T, R>(
  key: string | null,
  read: () => Promise<SessionResult<T>>,
  pick: (data: T) => R,
): R | null {
  const [got, setGot] = useState<{ key: string; value: R } | null>(null);
  useEffect(() => {
    if (key === null) return;
    let live = true;
    void read().then((result) => {
      if (live && result.ok) setGot({ key, value: pick(result.data) });
    });
    return () => {
      live = false;
    };
    // The key names everything the read depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return got && got.key === key ? got.value : null;
}

/** Whether anyone has given yet, ever: the overview only knows its own days. */
export const useAnyGifts = ({ id, status }: GivingOrganisationDetail) =>
  useOnce(
    status === 'pending' ? null : id,
    () =>
      apiFetch<{ rows: unknown[] }>(
        giftsPath(id, { status: 'successful', limit: '1' }),
      ),
    ({ rows }) => rows.length > 0,
  );

/** Whether the giving page takes gifts now. Only the owner, HQ admins, Finance and Viewers may ask. */
export const useTakesGifts = (
  { id }: GivingOrganisationDetail,
  /** Changes when the answer may have: a bank added, or its name checked. */
  after: string,
  wanted: boolean,
) =>
  useOnce(
    wanted ? `${id} ${after}` : null,
    () => loadOwnRoute(id),
    ({ takingGifts }) => takingGifts,
  );

/** Whether its own account with our payment partner needs the owner before gifts can be taken. */
export const useRouteWaits = (
  { id, role }: GivingOrganisationDetail,
  /** Changes when it may have been set up. */
  after: string,
  wanted: boolean,
) =>
  useOnce(
    wanted ? `${id} ${after}` : null,
    () => loadOwnRoute(id),
    (view) => routeTold(view, role).needsYou,
  );

/** How many people help run it. */
export const usePeople = (
  { id }: GivingOrganisationDetail,
  /** Changes when someone may have joined or left. */
  after: string,
  wanted: boolean,
) =>
  useOnce(
    wanted ? `${id} ${after}` : null,
    () => listGivingAdmins(id),
    (rows) => rows.length,
  );

/** How many purposes people can choose now. */
export const useShowing = (
  { id }: GivingOrganisationDetail,
  /** Changes when they may have been edited. */
  after: string,
  wanted: boolean,
) =>
  useOnce(
    wanted ? `${id} ${after}` : null,
    () => listGivingCategories(id),
    (rows: GivingCategoryRow[]) =>
      rows.filter((row) => !row.hidden && !row.archived).length,
  );
