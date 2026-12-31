import { useCallback, useEffect, useState } from 'react';
import type {
  MyMembership,
  MySharedTips,
  ShareAgreementView,
  WorkNoteView,
} from '@tipme/contracts';
import { loadWork, WORK_CHANGED } from '@/lib/business/members-api';
import { loadMyNotes } from '@/lib/business/notes-api';
import { loadMyShares, loadMySharedTips } from '@/lib/business/shares-api';
import {
  setOwnShift,
  shiftClock,
  shiftProblem,
} from '@/lib/business/shifts-api';
import { useBusinessLive } from '@/lib/business/use-business-live';

/** Everything Work shows about the places, read together and again on every change (work.tsx's). */
export function useWork() {
  const [places, setPlaces] = useState<MyMembership[] | null>();
  const [notes, setNotes] = useState<WorkNoteView[] | null>();
  const [shares, setShares] = useState<ShareAgreementView[] | null>();
  const [shared, setShared] = useState<MySharedTips[]>([]);
  const reload = useCallback(async () => {
    const [work, wrote, agreements, sent] = await Promise.all([
      loadWork(),
      loadMyNotes(),
      loadMyShares(),
      loadMySharedTips(),
    ]);
    const list = <T>(answer: { ok: true; data: T[] } | { ok: false }) =>
      answer.ok && Array.isArray(answer.data) ? answer.data : null;
    // A list already on the screen stays when a later read fails.
    setPlaces((before) => list(work) ?? before ?? null);
    setNotes((before) => wrote ?? before ?? null);
    setShares(list(agreements));
    setShared(list(sent) ?? []);
  }, []);
  useEffect(() => {
    const read = () => void reload();
    read();
    window.addEventListener(WORK_CHANGED, read);
    return () => window.removeEventListener(WORK_CHANGED, read);
  }, [reload]);
  useBusinessLive(() => void reload());
  return { places, notes, shares, shared, reload };
}

/** One person's shift at one place: what the server last said of it, and asking it to start or end. */
export function useShift(membership: MyMembership | null) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // This press's answer, until the page reads the membership again (a manager may end a shift too).
  const [answer, setAnswer] = useState<{
    of: MyMembership;
    on: boolean;
    startedAt: string | null;
  } | null>(null);
  const heard = answer !== null && answer.of === membership;
  const on = heard ? answer.on : (membership?.onShift ?? false);
  const startedAt = heard
    ? answer.startedAt
    : (membership?.shiftStartedAt ?? null);
  const press = async () => {
    if (busy || !membership) return;
    setBusy(true);
    setProblem('');
    const result = await setOwnShift(membership.memberId, !on);
    setBusy(false);
    if (result.ok)
      setAnswer({
        of: membership,
        on: result.data.onShift,
        startedAt: result.data.startedAt ?? null,
      });
    else setProblem(shiftProblem(result));
  };
  return {
    on,
    since: startedAt && shiftClock(startedAt),
    busy,
    problem,
    /** They pressed, and it was heard. */
    heard: answer !== null,
    press,
  };
}
