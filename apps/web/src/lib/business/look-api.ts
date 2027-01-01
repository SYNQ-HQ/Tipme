'use client';
import { useCallback, useEffect, useState } from 'react';
import type {
  BusinessLook,
  BusinessLookRequest,
  WeekHours,
} from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';

// Business Pro's customers' page (ADR-0029): what an owner has chosen. Every change answers with all
// of it, and the API has the public pages read again.

export const lookPath = (businessId: string, rest = '') =>
  `/v1/me/businesses/${encodeURIComponent(businessId)}/look${rest}`;
export const placePath = (
  businessId: string,
  locationId: string,
  what: string,
) => lookPath(businessId, `/places/${encodeURIComponent(locationId)}/${what}`);

export const saveLook = (businessId: string, body: BusinessLookRequest) =>
  apiFetch<BusinessLook>(lookPath(businessId), { method: 'PUT', body });

export const savePlaceHours = (
  businessId: string,
  locationId: string,
  hours: WeekHours | null,
) =>
  apiFetch<BusinessLook>(placePath(businessId, locationId, 'hours'), {
    method: 'PUT',
    body: { hours },
  });

/** `path` is the cover's or a place's photo's. */
export const sendPicture = (path: string, file: Blob) =>
  apiFetch<BusinessLook>(path, { method: 'PUT', file });
export const removePicture = (path: string) =>
  apiFetch<BusinessLook>(path, { method: 'DELETE' });

export type LookRead = ReturnType<typeof useLook>;

/** Reads only once `wanted`. `look` is undefined while it loads and null when it didn't. */
export function useLook(businessId: string, wanted: boolean) {
  const [look, setLook] = useState<BusinessLook | null>();
  const need = wanted && look === undefined;
  useEffect(() => {
    if (!need) return;
    let live = true;
    void apiFetch<BusinessLook>(lookPath(businessId)).then((result) => {
      if (live) setLook(result.ok ? result.data : null);
    });
    return () => {
      live = false;
    };
  }, [need, businessId]);
  const retry = useCallback(() => setLook(undefined), []);
  return { look, take: setLook, retry };
}
