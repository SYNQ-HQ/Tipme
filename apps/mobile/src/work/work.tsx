import { Fragment, useCallback, useEffect, useState } from 'react';
import * as Linking from 'expo-linking';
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
import { Lead, PanelBones } from '~/business/parts';
import { LoadFailed } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { WorkInvitations } from './invitations';
import { PlaceTop, WorkPlace } from './place';

/** Everything Work shows about the places, read together and again on every change (work.tsx's). */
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

/** Where this person works, for someone a business has invited. */
export function Work() {
  // An invitation's link may open while this is on the screen: the page then starts from that link.
  return <Places key={Linking.useLinkingURL() ?? ''} />;
}

function Places() {
  const work = useWork();
  const invitations = useInvitations(say);
  const places = work.places ?? [];
  // With one place, its name is the page's title.
  const only = places.length === 1 ? places[0] : undefined;
  const waiting =
    invitations.linkInvalid ||
    invitations.linked !== null ||
    invitations.invitations.length > 0;
  return (
    <Screen
      testID="work"
      title={only ? undefined : 'Work'}
      top={only && <PlaceTop membership={only} />}
      reads={work.places ? [{ reload: work.reload }] : undefined}
    >
      <WorkInvitations from={invitations} />
      {work.places === undefined ? (
        <PanelBones label="Loading where you work" heights={[28, 60, 44, 44]} />
      ) : work.places === null ? (
        <LoadFailed onRetry={work.reload} />
      ) : places.length === 0 ? (
        !waiting && (
          <Lead
            title="You don’t work anywhere on TipMe yet"
            body="When a business invites you, it shows here."
          />
        )
      ) : (
        places.map((membership) => (
          <Fragment key={membership.memberId}>
            {!only && <PlaceTop membership={membership} />}
            <WorkPlace
              membership={membership}
              notes={work.notes}
              shares={work.shares}
              shared={work.shared}
              reload={() => void work.reload()}
            />
          </Fragment>
        ))
      )}
    </Screen>
  );
}
