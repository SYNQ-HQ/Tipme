'use client';
import { useCallback, useEffect, useState } from 'react';
import type { BusinessDetail, MyBusinessRoles } from '@tipme/contracts';
import { useAccount } from '@/components/account/account-context';
import { useManagedLogo } from '@/lib/business/logo';
import { loadBusinessRoles } from '@/lib/business/roles-api';
import { apiFetch } from '@/lib/session-client';
import { useBusinessRevision } from '@/lib/business/use-business-live';

/**
 * The Business page's reads, shared by today's page and the poster Business (moved out of
 * business-view.tsx unchanged): what the signed-in person manages, the one chosen (`?business=`
 * after creating one), its detail kept with the business it belongs to, and its logo.
 */
export function useBusinessPage() {
  const [roles, setRoles] = useState<MyBusinessRoles | null | undefined>(
    undefined,
  );
  const [chosen, setChosen] = useState<string | null>(null);
  // Kept with the business it belongs to, so switching never shows the last one's detail.
  const [loaded, setLoaded] = useState<{
    id: string;
    detail: BusinessDetail | null;
  } | null>(null);

  useEffect(() => {
    void loadBusinessRoles().then((loaded) => {
      setRoles(loaded);
      // `?business=` (after creating one) chooses it, when this person manages it.
      const asked = new URLSearchParams(window.location.search).get('business');
      const manages = loaded?.manages ?? [];
      setChosen(
        manages.find((entry) => entry.businessId === asked)?.businessId ??
          manages[0]?.businessId ??
          null,
      );
    });
  }, []);

  const revision = useBusinessRevision();
  const [asked, setAsked] = useState(0);
  /** Reads the business again: its plan changed on this page (Business → Plan). */
  const refresh = useCallback(() => setAsked((n) => n + 1), []);
  useEffect(() => {
    if (!chosen) return;
    void apiFetch<BusinessDetail>(`/v1/me/businesses/${chosen}`).then(
      (result) => {
        // A failed re-read keeps what is shown; only the first read shows the failure.
        if (!result.ok && revision + asked > 0) return;
        setLoaded({ id: chosen, detail: result.ok ? result.data : null });
      },
    );
  }, [chosen, revision, asked]);
  const detail = loaded?.id === chosen ? loaded.detail : null;
  const logo = useManagedLogo(detail);
  // Business sign-up (Phase D): what happens next while waiting, the verified moment, and a page
  // of their own for a login with none. Off: today's page exactly.
  const { account, flags, accountOnly } = useAccount();
  const signup = flags?.businessSignup === true;
  const sharesOn = flags?.businessShares === true;

  const manages = roles?.manages ?? [];
  const current = manages.find((entry) => entry.businessId === chosen);
  /** A write's answer, shown at once by every section and the heading. */
  const onChange = (next: BusinessDetail) =>
    setLoaded({ id: next.id, detail: next });

  return {
    roles,
    chosen,
    setChosen,
    detail,
    logo,
    account,
    accountOnly,
    signup,
    sharesOn,
    manages,
    current,
    onChange,
    refresh,
  };
}
