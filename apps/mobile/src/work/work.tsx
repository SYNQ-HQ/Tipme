import * as Linking from 'expo-linking';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useNavigationState } from 'expo-router/react-navigation';
import { useEffect, useState } from 'react';
import type { MyMembership } from '@tipme/contracts';
import { useInvitations } from '@/app/dashboard/work/use-invitations';
import { useAccount } from '@/components/account/account-context';
import { API_ORIGIN, businessLogoSource } from '@/lib/avatar-source';
import { joinCodeFrom } from '@/lib/business/join-link';
import { workChanged } from '@/lib/business/members-api';
import type { FlowPage } from '~/shell/flow';
import { SheetFlow } from '~/shell/sheet-flow';
import { Logo } from '~/ui/avatar';
import { ListRow, Section } from '~/ui/list';
import { Alone, Face, LoadFailed, Notice, RowBones } from '~/ui/parts';
import { TextButton } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { INVITED_TO, useInvitationPage, type Invited } from './invitation-page';
import { placeName, usePlacePages } from './place-pages';
import { useWork } from './use-work';
import { PROBLEM_WORDS } from './words';

const FACE = 36;
/** An invitation that is known of and hasn't come by now is no longer waited for. */
const LATE_MS = 8000;

/** Where this person works, and who asks them to (the board, batch 22). `?at=`: one of the places. */
export function Work() {
  const { at } = useLocalSearchParams<{ at?: string }>();
  // An invitation's link may open while this is on the screen: it then starts from that link.
  return (
    <Places key={`${Linking.useLinkingURL() ?? ''} ${at ?? ''}`} at={at} />
  );
}

type Picked = { kind: 'place' | 'invitation'; id: string };

function Places({ at }: { at: string | undefined }) {
  const router = useRouter();
  const alone = useNavigationState((state) => state.index === 0);
  const work = useWork();
  const invitations = useInvitations(say);
  const waiting = useWaiting(invitations);
  const [picked, setPicked] = useState<Picked | null>(null);

  const places = work.places ?? [];
  const invited: Invited[] = [
    ...(invitations.linked
      ? [
          {
            id: 'link',
            invitation: invitations.linked.preview,
            answer: { code: invitations.linked.code },
          },
        ]
      : []),
    ...invitations.invitations.map((invitation) => ({
      id: invitation.id,
      invitation,
      answer: { invitationId: invitation.id },
      businessId: invitation.businessId,
    })),
  ];
  const asked = places.find((place) => place.memberId === at);
  const linked = invited.find((one) => one.id === 'link');
  const several =
    waiting ||
    places.length + invited.length !== 1 ||
    invitations.blocked.length > 0 ||
    invitations.linkInvalid;
  // The one thing there is, or was asked for, is the first page; anything else starts at the list.
  const first: { place?: MyMembership; invitation?: Invited } | null = asked
    ? { place: asked }
    : linked
      ? { invitation: linked }
      : several || !work.places
        ? null
        : { place: places[0], invitation: invited[0] };
  const place =
    first?.place ??
    places.find(
      (one) => picked?.kind === 'place' && one.memberId === picked.id,
    );
  const invitation =
    first?.invitation ??
    invited.find(
      (one) => picked?.kind === 'invitation' && one.id === picked.id,
    );

  const back = () => setPicked(null);
  const placePages = usePlacePages({
    membership: place ?? null,
    work,
    onLeft: () => {
      // Opened from the account for this place alone, there is nothing left to see here.
      if (first && !alone) router.back();
      else back();
    },
  });
  const invitationPage = useInvitationPage(
    invitation ?? null,
    (of, outcome) => {
      back();
      invitations.answered(
        of.invitation.businessName,
        outcome,
        of.id === 'link',
      );
      // The account's list counts the ones that wait.
      if (outcome !== 'accepted') workChanged();
    },
  );

  const deep: FlowPage[] = place
    ? placePages.pages
    : invitation
      ? [invitationPage]
      : [];
  const list: FlowPage = {
    key: 'work',
    title: 'Work',
    small: true,
    body: (
      <Screen
        testID="work"
        reads={work.places ? [{ reload: work.reload }] : undefined}
      >
        <List
          work={work}
          from={invitations}
          invited={invited}
          waiting={waiting}
          onOpen={setPicked}
        />
      </Screen>
    ),
  };
  return (
    <SheetFlow
      pages={
        first
          ? [{ ...deep[0]!, key: 'work' }, ...deep.slice(1)]
          : [list, ...deep]
      }
      onBack={() => {
        if (!placePages.back()) back();
      }}
    />
  );
}

/** One that TipMe says waits, or whose link was opened, hasn't been read yet. */
function useWaiting(from: ReturnType<typeof useInvitations>): boolean {
  const { roles } = useAccount();
  const [link] = useState(() => joinCodeFrom(location.hash) !== null);
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), LATE_MS);
    return () => clearTimeout(timer);
  }, []);
  const here =
    from.invitations.length > 0 ||
    from.blocked.length > 0 ||
    from.linked !== null ||
    from.linkInvalid;
  const [heard, setHeard] = useState(false);
  if (here && !heard) setHeard(true);
  return !heard && !late && (link || (roles?.invitations ?? 0) > 0);
}

function List({
  work,
  from,
  invited,
  waiting,
  onOpen,
}: {
  work: ReturnType<typeof useWork>;
  from: ReturnType<typeof useInvitations>;
  invited: readonly Invited[];
  waiting: boolean;
  onOpen: (picked: Picked) => void;
}) {
  const t = useTheme();
  const { roles } = useAccount();
  const { places } = work;
  if (places === null && invited.length === 0 && !waiting)
    return <LoadFailed onRetry={work.reload} />;
  if (places === undefined || (waiting && !places?.length))
    return (
      <Section>
        <RowBones rows={2} label="Loading where you work" />
      </Section>
    );
  const logo = (memberId: string) =>
    businessLogoSource(
      roles?.works.find((one) => one.memberId === memberId)?.logoPath,
      API_ORIGIN,
    );
  return (
    <>
      {from.linkInvalid && (
        <Notice
          title="That invitation isn’t valid any more"
          body="It may have been used, or sent to another account. Ask the business for a new one."
        />
      )}
      {invited.length > 0 && (
        <Section name="Invitations" inset="face">
          {invited.map(({ id, invitation }) => {
            const name = [invitation.businessName, invitation.locationName]
              .filter(Boolean)
              .join(', ');
            return (
              <ListRow
                key={id}
                title={name}
                small={INVITED_TO[invitation.kind]}
                before={<Face icon="shop" size={FACE} />}
                chev
                role="button"
                label={`${name}, ${INVITED_TO[invitation.kind]}`}
                onPress={() => onOpen({ kind: 'invitation', id })}
              />
            );
          })}
        </Section>
      )}
      {places && places.length > 0 && (
        <Section name="Where you work" inset="face">
          {places.map((place) => (
            <ListRow
              key={place.memberId}
              title={placeName(place)}
              value={place.onShift ? 'On shift' : undefined}
              before={
                <Logo
                  name={place.business.name}
                  src={logo(place.memberId)}
                  size={FACE}
                  letter={<Face icon="cal" size={FACE} />}
                />
              }
              chev
              role="button"
              onPress={() => onOpen({ kind: 'place', id: place.memberId })}
            />
          ))}
        </Section>
      )}
      {places?.length === 0 && invited.length === 0 && !from.linkInvalid && (
        <Alone
          top={from.blocked.length > 0}
          icon="shop"
          title="You don’t work anywhere on TipMe yet"
          body="When a business invites you, it shows here."
        />
      )}
      {from.blocked.length > 0 && (
        <Section name="Invitations you stopped">
          {from.blocked.map((entry) => (
            <ListRow
              key={entry.businessId}
              title={entry.name}
              end={
                <TextButton
                  label="Allow again"
                  accessibilityLabel={`Allow ${entry.name} again`}
                  color={t.link}
                  onPress={() =>
                    void from.allow(entry).then((ok) => {
                      if (ok) workChanged();
                      else say(PROBLEM_WORDS.failed);
                    })
                  }
                />
              }
            />
          ))}
        </Section>
      )}
    </>
  );
}
