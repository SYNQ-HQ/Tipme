import { Fragment } from 'react';
import * as Linking from 'expo-linking';
import { useInvitations } from '@/app/dashboard/work/use-invitations';
import { Lead, PanelBones } from '~/business/parts';
import { LoadFailed } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { WorkInvitations } from './invitations';
import { PlaceTop, WorkPlace } from './place';
import { useWork } from './use-work';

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
