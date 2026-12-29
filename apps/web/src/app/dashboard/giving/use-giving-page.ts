'use client';
import { useCallback, useEffect, useState } from 'react';
import type { GivingOrganisationDetail, MyGivingRoles } from '@tipme/contracts';
import { usePrivateLogo } from '@/lib/business/logo';
import { hashTarget } from '@/lib/giving/get-ready';
import { mayReadBank } from '@/lib/giving/settlement-bank';
import { chooseOrganisation } from '@/lib/giving/dashboard-period';
import { useOrganisationBank } from '@/lib/giving/giving-settlement-api';
import {
  givingImagePreviewPath,
  loadGivingOrganisation,
  loadGivingRoles,
} from '@/lib/giving/setup-api';

/**
 * The Giving page's reads, shared by today's page and the poster Giving home (moved out of
 * giving-shell.tsx unchanged): what this login helps run, the one chosen (`?org=`), its detail kept
 * with the organisation it belongs to, the owner's bank and the logo.
 */
export function useGivingPage() {
  const [roles, setRoles] = useState<MyGivingRoles | null | undefined>(
    undefined,
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Kept with the organisation it belongs to, so switching never shows the last one's detail.
  const [loaded, setLoaded] = useState<{
    id: string;
    attempt: number;
    detail: GivingOrganisationDetail | null;
  } | null>(null);

  // An `?org=` that isn't this login's: the generic not-found, as the money pages show.
  const [foreign, setForeign] = useState(false);

  const readRoles = (prefer?: string) =>
    void loadGivingRoles().then((found) => {
      setRoles(found);
      const ids = (found?.organisations ?? []).map((entry) => entry.id);
      // Just joined: the organisation joined, else the first one.
      if (prefer !== undefined) {
        setForeign(false);
        setChosen(ids.includes(prefer) ? prefer : (ids[0] ?? null));
        return;
      }
      // Otherwise the address decides (chooseOrganisation): `?org=` when it is this login's, the
      // first one when it names none, and never another organisation's page in its place.
      const asked = new URLSearchParams(window.location.search).get('org');
      const id = chooseOrganisation(asked, ids);
      setForeign(asked !== null && id === null);
      setChosen(id);
    });
  useEffect(() => readRoles(), []);

  useEffect(() => {
    if (!chosen) return;
    void loadGivingOrganisation(chosen).then((result) =>
      setLoaded({
        id: chosen,
        attempt,
        detail: result.ok ? result.data : null,
      }),
    );
  }, [chosen, attempt]);
  const current = loaded?.id === chosen ? loaded : null;
  const detail = current?.detail ?? null;
  // A notice's `#verification` link opens before the organisation has loaded, so the browser has
  // nothing to scroll to. Once a detail renders, go to what the address names. No smooth scroll:
  // reduced motion holds.
  const detailId = detail?.id;
  useEffect(() => {
    if (!detailId) return;
    const target = hashTarget(window.location.hash);
    if (target)
      document.getElementById(target)?.scrollIntoView({ block: 'start' });
  }, [detailId]);
  // Only the seats that may see a verified organisation's bank read it (the rest are refused).
  const bank = useOrganisationBank(
    detail?.id ?? '',
    detail !== null && mayReadBank(detail.role) && detail.status === 'verified',
  );
  const logo = usePrivateLogo(
    detail ? givingImagePreviewPath(detail.id, 'logo') : '',
    detail?.logoPath,
  );

  /** Read again behind what is shown; a failed read leaves it as it is. */
  const refresh = useCallback(async () => {
    if (!chosen) return;
    const result = await loadGivingOrganisation(chosen);
    if (result.ok)
      setLoaded((was) =>
        was?.id === chosen ? { ...was, detail: result.data } : was,
      );
  }, [chosen]);

  const choose = (id: string) => {
    setChosen(id);
    // The address names the organisation, so the account menu wears it and a reload keeps it.
    history.replaceState(
      null,
      '',
      `/dashboard/giving?org=${encodeURIComponent(id)}`,
    );
  };

  return {
    roles,
    chosen,
    foreign,
    current,
    detail,
    bank,
    logo,
    choose,
    /** `?org=` changed while the page stayed open; only the redesign follows it. */
    follow: (asked: string) => {
      if (!roles) return;
      const id = chooseOrganisation(
        asked,
        roles.organisations.map((entry) => entry.id),
      );
      setForeign(id === null);
      setChosen(id);
    },
    readRoles,
    retry: () => setAttempt((n) => n + 1),
    /** A write answered with the organisation: every section and the heading show it at once. */
    onChange: (next: GivingOrganisationDetail) =>
      setLoaded((was) =>
        // Answered after another organisation was chosen: that one stays open.
        was && was.id !== next.id
          ? was
          : { id: next.id, attempt, detail: next },
      ),
    refresh,
  };
}
