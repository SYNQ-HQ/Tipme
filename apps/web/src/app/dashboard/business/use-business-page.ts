'use client';
import { useCallback, useEffect, useState } from 'react';
import type { BusinessDetail, MyBusinessRoles } from '@tipme/contracts';
import { useAccount } from '@/components/account/account-context';
import { useManagedLogo } from '@/lib/business/logo';
import { loadBusinessRoles } from '@/lib/business/roles-api';
import { apiFetch } from '@/lib/session-client';
import { useBusinessAddress } from './use-business-address';
import { useBusinessRevision } from '@/lib/business/use-business-live';

/**
 * The Business page's reads, shared by today's page and the poster Business (moved out of
 * business-view.tsx unchanged): what the signed-in person manages, the one chosen (`?business=`,
 * else the first), its detail kept with the business it belongs to, and its logo.
 */
export function useBusinessPage() {
  const [list, setList] = useState<MyBusinessRoles | null | undefined>(
    undefined,
  );
  const { asked: named, plan, choose } = useBusinessAddress();
  // Kept with the business it belongs to, so switching never shows the last one's detail.
  const [loaded, setLoaded] = useState<{
    id: string;
    detail: BusinessDetail | null;
  } | null>(null);

  /** The address the list was last read for, since this page was last shown. */
  const [readFor, setReadFor] = useState<{ named: string | null } | null>(null);

  // Read again for each address: Next keeps this page, and its old list, while another one shows, so a
  // business added or accepted since is not in it yet.
  useEffect(() => {
    let left = false;
    void loadBusinessRoles().then((read) => {
      if (left) return;
      // Not answered for a business already shown: what is shown stays.
      setList((shown) =>
        read === null && shown?.manages.some((b) => b.businessId === named)
          ? shown
          : read,
      );
      setReadFor({ named });
    });
    return () => {
      left = true;
      setReadFor(null);
    };
  }, [named]);
  const known =
    named === null || list?.manages.some((b) => b.businessId === named);
  // An old list proves nothing about a business it doesn't have: as if still loading.
  const roles = known || readFor?.named === named ? list : undefined;
  const manages = roles?.manages ?? [];
  const mine = manages.find((entry) => entry.businessId === named);
  const current = mine ?? manages[0];
  const chosen = current?.businessId ?? null;
  /** The address names a business this person doesn't manage: its plan is never another one's. */
  const missing = Boolean(roles) && named !== null && !mine;
  // The home shows their first one instead, as before: the address then says so too.
  useEffect(() => {
    if (missing && !plan && chosen) choose(chosen);
  }, [missing, plan, chosen, choose]);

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
  /** Asked for and not answered: `detail` is null, but nothing is loading. */
  const failed = loaded?.id === chosen && loaded.detail === null;
  const logo = useManagedLogo(detail);
  // Business sign-up (Phase D): what happens next while waiting, the verified moment, and a page
  // of their own for a login with none. Off: today's page exactly.
  const { account, flags, accountOnly } = useAccount();
  const signup = flags?.businessSignup === true;
  const sharesOn = flags?.businessShares === true;

  /** A write's answer, shown at once by every section and the heading. */
  const onChange = (next: BusinessDetail) =>
    setLoaded({ id: next.id, detail: next });

  return {
    roles,
    chosen,
    setChosen: choose,
    plan,
    missing,
    detail,
    failed,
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
