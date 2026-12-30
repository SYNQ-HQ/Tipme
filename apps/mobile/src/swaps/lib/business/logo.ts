import { useEffect, useState } from 'react';
import type { BusinessDetail } from '@tipme/contracts';
import { apiFetch, apiUrl } from '@/lib/session-client';

// A business's logo in the dashboard (lib/business/logo.ts on the website). It is read as the signed-in
// person from their own private route, and kept as a data address: a phone's picture has no blob address.

const base = (businessId: string) =>
  `/v1/me/businesses/${encodeURIComponent(businessId)}/logo`;

export const uploadBusinessLogo = (businessId: string, file: Blob) =>
  apiFetch<BusinessDetail>(base(businessId), { method: 'PUT', file });

export const removeBusinessLogo = (businessId: string) =>
  apiFetch<BusinessDetail>(base(businessId), { method: 'DELETE' });

/** A picture from TipMe as something both a screen and a printed page can draw; null when it didn't load. */
export async function readPicture(url: string): Promise<string | null> {
  try {
    const response = await fetch(url, {
      credentials: 'include',
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const blob = await response.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** `key` changes with each new logo (its public path), so a new one is read again; none when null. */
export function usePrivateLogo(path: string, key: string | null | undefined) {
  const [loaded, setLoaded] = useState<{
    key: string;
    url: string | null;
  } | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    void readPicture(apiUrl(path)).then((url) => {
      if (live) setLoaded({ key, url });
    });
    return () => {
      live = false;
    };
  }, [path, key]);
  return key && loaded?.key === key ? loaded.url : null;
}

/** A manager's view of their business's logo (any status). */
export const useManagedLogo = (business: BusinessDetail | null) =>
  usePrivateLogo(business ? base(business.id) : '', business?.logoPath);
