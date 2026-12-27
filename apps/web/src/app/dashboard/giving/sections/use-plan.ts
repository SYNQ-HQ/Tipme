'use client';
import { useCallback, useEffect, useState } from 'react';
import type {
  GivingLapseKeep,
  GivingOrganisationDetail,
  GivingPro,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  givingPlanView,
  keepChoices,
  keepRequest,
  planRefusal,
  toggleKept,
} from '@/lib/giving/pro-plan';
import {
  loadGivingKeep,
  loadGivingOrganisation,
  loadGivingPro,
  saveGivingKeep,
  startGivingPro,
} from '@/lib/giving/setup-api';

const COPY = GIVING_COPY.setup;
const WORDS = COPY.plan;

/**
 * Giving Pro's state and buy (Task 13, spec §7), for the owner only, shared by today's Plan section
 * and the poster's (the Giving board's G12), moved out of plan.tsx unchanged: the plan and the
 * price staff set are read from the server, never assumed; buying a month sends the price shown and
 * goes to our payment partner's checkout. A return from the checkout proves nothing: this reads the
 * server again, and Pro starts only once the partner's confirmation is recorded.
 */
export function useGivingPlan(
  organisation: GivingOrganisationDetail,
  onChange: (next: GivingOrganisationDetail) => void,
) {
  const [state, setState] = useState<GivingPro | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState('');

  const read = useCallback(async () => {
    const result = await loadGivingPro(organisation.id);
    setState(result.ok ? result.data : null);
    // The plan moved (a payment confirmed, or a lapse): every section re-reads the organisation.
    if (result.ok && result.data.plan !== organisation.plan) {
      const fresh = await loadGivingOrganisation(organisation.id);
      if (fresh.ok) onChange(fresh.data);
    }
  }, [organisation.id, organisation.plan, onChange]);

  useEffect(() => {
    void loadGivingPro(organisation.id).then((result) =>
      setState(result.ok ? result.data : null),
    );
  }, [organisation.id]);
  // Back from our payment partner's page may restore this page from the back/forward cache, still
  // busy (as appreciation-form.tsx handles for tips): the buy button is ready again.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(false);
    };
    addEventListener('pageshow', restored);
    return () => removeEventListener('pageshow', restored);
  }, []);

  const view = state ? givingPlanView(state, organisation.status) : null;

  const buy = async (priceMinor: string) => {
    if (busy) return;
    setBusy(true);
    setLine('');
    const result = await startGivingPro(organisation.id, priceMinor);
    if (result.ok && result.data.checkoutUrl) {
      window.location.assign(result.data.checkoutUrl);
      return;
    }
    setBusy(false);
    if (result.ok) {
      await read();
      return;
    }
    setLine(planRefusal(result.code));
    if (result.code !== 'NETWORK') await read();
  };

  return { state, view, busy, line, read, buy };
}

/** After a lapse: how many categories and admins wait for a renewal (null until read, or failed). */
export function usePausedCount(organisationId: string) {
  const [paused, setPaused] = useState<GivingLapseKeep['paused'] | null>(null);
  useEffect(() => {
    void loadGivingKeep(organisationId).then((result) =>
      setPaused(result.ok ? result.data.paused : null),
    );
  }, [organisationId]);
  return paused;
}

/**
 * What stays when Giving Pro ends (spec §7.1): up to 6 organisation categories and one HQ admin,
 * shown with the server's answer of what would stay now (the owner's saved choice, else the
 * defaults); saving sends the ticks as they are, and the server re-checks them (ruling G-R13).
 */
export function useKeepChooser(organisationId: string) {
  const [keep, setKeep] = useState<GivingLapseKeep | null | undefined>(
    undefined,
  );
  const [picked, setPicked] = useState<string[]>([]);
  const [adminId, setAdminId] = useState<string | null>(null);
  // Whether the owner ticked a category here: until then the categories stay on the default.
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState<{ tone: 'status' | 'error'; text: string }>({
    tone: 'status',
    text: '',
  });

  const take = useCallback((data: GivingLapseKeep) => {
    setKeep(data);
    setPicked(data.keep.categoryIds);
    setAdminId(data.keep.adminId);
    setTouched(false);
  }, []);
  const read = useCallback(async () => {
    const result = await loadGivingKeep(organisationId);
    if (result.ok) take(result.data);
    else setKeep(null);
  }, [organisationId, take]);
  useEffect(() => {
    void loadGivingKeep(organisationId).then((result) =>
      result.ok ? take(result.data) : setKeep(null),
    );
  }, [organisationId, take]);

  const choices = keep ? keepChoices(keep) : null;

  /** Ticks or unticks a category: the owner has now chosen. */
  const tick = (categoryId: string) => {
    if (!keep) return;
    setTouched(true);
    setPicked((now) => toggleKept(now, categoryId, keep.limit));
  };

  /** Whether it was saved. */
  const save = async (): Promise<boolean> => {
    if (busy || !keep) return false;
    setBusy(true);
    setLine({ tone: 'status', text: '' });
    const result = await saveGivingKeep(
      organisationId,
      keepRequest(keep, picked, adminId, touched),
    );
    setBusy(false);
    if (result.ok) {
      take(result.data);
      setLine({ tone: 'status', text: WORDS.keepSaved });
      return true;
    }
    if (result.code === 'VALIDATION_FAILED') {
      setLine({ tone: 'error', text: WORDS.keepChanged });
      await read();
      return false;
    }
    setLine({
      tone: 'error',
      text: result.code === 'NETWORK' ? COPY.offline : WORDS.failed,
    });
    return false;
  };

  return {
    keep,
    choices,
    picked,
    tick,
    adminId,
    setAdminId,
    busy,
    line,
    read,
    save,
  };
}
