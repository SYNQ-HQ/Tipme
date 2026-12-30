import { useLocalSearchParams, useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Alert } from 'react-native';
import { revokeInvitation } from '@/lib/business/members-api';
import { removeManager } from '@/lib/business/setup-api';
import { ListRow, Section, ValueRow } from '~/ui/list';
import { Alone } from '~/ui/parts';
import { buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { soonDay } from './days';
import { inBusiness, type InBusiness } from './place';
import { FAILED, useRun } from './sheets';
import { ASK_TIPME, invited } from './team-words';

/** The phone's own question before something that can't be put back: Cancel, then what it does in red. */
export const askFirst = (
  title: string,
  words: string,
  yes: string,
  onYes: () => void,
  no = 'Cancel',
) =>
  Alert.alert(title, words, [
    { text: no, style: 'cancel' },
    { text: yes, style: 'destructive', onPress: onYes },
  ]);

/** Who or what this page was about isn't there any more. */
export const Left = ({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) => (
  <Screen title="" small middle>
    <Alone icon="person" title={title}>
      {children}
    </Alone>
  </Screen>
);

/** A page about one of them, whose only act takes it away: done, it goes back and says so. */
export function useTakeAway() {
  const router = useRouter();
  const { busy, problem, go } = useRun();
  return {
    busy,
    problem,
    /** `run` answers what to say once it is done, or a refusal; null when it has gone somewhere itself. */
    take: (run: () => Promise<{ done: string } | { refused: string } | null>) =>
      void go(async () => {
        const answer = await run();
        if (!answer) return;
        if ('refused' in answer) {
          buzz.refused();
          return answer.refused;
        }
        buzz.done();
        say(answer.done);
        router.back();
      }),
  };
}

/** Someone asked to join who hasn't answered. */
export const Invited = inBusiness('Invitation', AnInvitation, { rows: 3 });

function AnInvitation({
  business,
  invitations,
  placeName,
  reloadTeam,
}: InBusiness) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { busy, problem, take } = useTakeAway();
  const row = invitations.rows?.find((one) => one.id === id);
  if (!row) return <Left title="This invitation isn’t open any more" />;
  const place = placeName(row.locationId);
  const cancel = () =>
    askFirst(
      'Cancel this invitation?',
      'It stops working straight away.',
      'Cancel invitation',
      () =>
        take(async () => {
          const result = await revokeInvitation(business.id, row.id);
          // Answered while this was open: the list says what became of it.
          if (!result.ok && result.status !== 404 && result.status !== 409)
            return { refused: FAILED };
          reloadTeam();
          return {
            done: result.ok
              ? 'Invitation cancelled'
              : 'That invitation was already answered',
          };
        }),
      'Keep it',
    );
  return (
    <Screen title={invited(row)} small held={busy} testID="business-invitation">
      <Section>
        {[
          <ValueRow key="role" label="Role">
            {row.kind === 'staff'
              ? 'Team member'
              : row.role === 'owner'
                ? 'Owner'
                : 'Manager'}
          </ValueRow>,
          place && (
            <ValueRow key="place" label="Place">
              {place}
            </ValueRow>
          ),
          <ValueRow key="until" label="Works until">
            {soonDay(row.expiresAt)}
          </ValueRow>,
        ].filter(Boolean)}
      </Section>
      <Section foot={problem} bad>
        <ListRow
          title="Cancel invitation"
          ink="bad"
          busy={busy}
          onPress={cancel}
        />
      </Section>
    </Screen>
  );
}

/** Someone else who runs it. A manager can be removed here; another owner only by TipMe. */
export const Manager = inBusiness('Runs it', AManager, { rows: 2 });

function AManager({ business, managers, owner, placeName }: InBusiness) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { busy, problem, take } = useTakeAway();
  const row = managers.rows?.find((one) => one.managerId === id);
  if (!row) return <Left title="They don’t run this business any more" />;
  const place = placeName(row.locationId);
  const isOwner = row.role === 'owner';
  const remove = () =>
    askFirst(
      `Remove ${row.name}?`,
      `They can’t manage ${place} any more.`,
      'Remove',
      () =>
        take(async () => {
          const result = await removeManager(business.id, row.managerId);
          if (!result.ok && result.status !== 404) return { refused: FAILED };
          managers.reload();
          return { done: 'Removed' };
        }),
    );
  return (
    <Screen title={row.name} small held={busy} testID="business-manager">
      <Section foot={isOwner ? ASK_TIPME : undefined}>
        {[
          <ValueRow key="role" label="Role">
            {isOwner ? 'Owner' : 'Manager'}
          </ValueRow>,
          place && (
            <ValueRow key="place" label="Place">
              {place}
            </ValueRow>
          ),
        ].filter(Boolean)}
      </Section>
      {isOwner ? (
        <Section>
          <ListRow
            title="Ask TipMe"
            ink="link"
            chev={false}
            href="/dashboard/help"
          />
        </Section>
      ) : (
        owner && (
          <Section foot={problem} bad>
            <ListRow title="Remove" ink="bad" busy={busy} onPress={remove} />
          </Section>
        )
      )}
    </Screen>
  );
}
