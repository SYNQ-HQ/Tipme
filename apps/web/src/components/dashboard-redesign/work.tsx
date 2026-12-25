'use client';
import { useCallback, useEffect, useState } from 'react';
import type {
  MyMembership,
  MySharedTips,
  ShareAgreementView,
  WorkNoteView,
} from '@tipme/contracts';
import { useInvitations } from '@/app/dashboard/work/use-invitations';
import { loadWork, WORK_CHANGED } from '@/lib/business/members-api';
import { loadMyNotes } from '@/lib/business/notes-api';
import { loadMyShares, loadMySharedTips } from '@/lib/business/shares-api';
import { useBusinessLive } from '@/lib/business/use-business-live';
import { Bone, LoadFailedCard } from './parts';
import { Toast, useToast } from './toast';
import { WorkInvitations } from './work-invitations';
import { WorkPlace } from './work-place';

/** Everything Work shows about the places, read together and again on every change. */
function useWork() {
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
    const list = <T,>(answer: { ok: true; data: T[] } | { ok: false }) =>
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

/**
 * The redesigned Work (approved on the review board, 24 Dec 2026): invitations and share requests
 * above everything, then each place with the shift first. Every read and send is today's.
 */
export function RedesignWork() {
  const { text, say } = useToast();
  const work = useWork();
  const invitations = useInvitations(say);
  const places = work.places ?? [];
  const alone = places.length === 1;
  const waiting =
    invitations.linkInvalid ||
    invitations.linked !== null ||
    invitations.invitations.length > 0;
  return (
    <div className="dr-work">
      {!alone && (
        <div className="dr-title">
          <h1>Work</h1>
        </div>
      )}
      <WorkInvitations from={invitations} say={say} />
      {work.places === undefined ? (
        <div role="status" className="dr-panel dr-bones">
          <span className="sr-only">Loading where you work</span>
          <Bone height={28} width="50%" />
          <Bone height={60} />
          <Bone height={44} />
          <Bone height={44} />
        </div>
      ) : work.places === null ? (
        <LoadFailedCard onRetry={work.reload} />
      ) : places.length === 0 ? (
        !waiting && (
          <section className="dr-card">
            <p className="dr-lead">You don’t work anywhere on TipMe yet</p>
            <p className="dr-quiet">
              When a business invites you, it shows here.
            </p>
          </section>
        )
      ) : (
        places.map((membership) => (
          <WorkPlace
            key={membership.memberId}
            membership={membership}
            alone={alone}
            notes={work.notes}
            shares={work.shares}
            shared={work.shared}
            say={say}
            reload={() => void work.reload()}
          />
        ))
      )}
      <Toast text={text} />
    </div>
  );
}
