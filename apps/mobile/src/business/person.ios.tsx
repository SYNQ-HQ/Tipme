import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { MemberRow, MemberWeek } from '@tipme/contracts';
import { useOnline } from '@/components/use-online';
import { codeUrl } from '@/lib/business-sign';
import { removeMember } from '@/lib/business/members-api';
import { setMemberShift, shiftProblem } from '@/lib/business/shifts-api';
import { WEB_ORIGIN } from '~/native/config';
import { ListRow, ListSwitch, Section, ValueRow } from '~/ui/list';
import { Money } from '~/ui/money';
import { Alone, Bone, Face, LoadFailed } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { CodeCard } from './code-card';
import { limitsNow } from './parts';
import { inBusiness, type InBusiness } from './place';
import { FAILED } from './sheets';
import { askFirst, Left, useTakeAway } from './team-pages';

const TEAM = '/dashboard/business/team';
const GONE = 'This person isn’t on your team';

/** The one this page is about; undefined while the team is read, null when they aren't on it. */
function useOne(
  { staff }: InBusiness,
  given?: string,
): MemberRow | null | undefined {
  const params = useLocalSearchParams<{ memberId: string }>();
  const memberId = given ?? params.memberId;
  // Read again without them (they were just removed): the page stays theirs until it has gone.
  const [last, setLast] = useState<MemberRow>();
  const one = staff.members?.find((row) => row.memberId === memberId);
  if (one && one !== last) setLast(one);
  return one ?? last ?? (staff.members === undefined ? undefined : null);
}
const pausedHere = ({ business }: InBusiness, one: MemberRow) => {
  const free = limitsNow(business);
  return Boolean(
    free?.overLimit && free.pausedMemberIds.includes(one.memberId),
  );
};

/** Someone on the team: whether they are on, their week, their share, their code. `memberId`: not the address's. */
export const Person = inBusiness<{ memberId?: string }>('', APerson, {
  rows: 5,
});

function APerson({ memberId, ...here }: InBusiness & { memberId?: string }) {
  const one = useOne(here, memberId);
  const { staff } = here;
  if (staff.members === null)
    return (
      <Screen title="" small>
        <LoadFailed onRetry={async () => here.reloadTeam()} />
      </Screen>
    );
  if (one === null) return <Left title={GONE} />;
  if (one === undefined)
    return (
      <Screen title="" small>
        <Bone height={200} />
      </Screen>
    );
  return <Drawn here={here} one={one} />;
}

const count = (shown: MemberWeek['tips'] | MemberWeek['notes']) =>
  'n' in shown ? shown.n : 'hidden' in shown ? 'Hidden' : 'Fewer than 3';

function Drawn({ here, one }: { here: InBusiness; one: MemberRow }) {
  const t = useTheme();
  const { business, staff, week, placeName } = here;
  const { memberId, shownName } = one;
  const { busy, problem, take } = useTakeAway();
  const theirs = week.read?.tips[one.locationId]?.people.find(
    (person) => person.memberId === memberId,
  );
  const share = staff.shares?.find((row) => row.memberId === memberId);
  const paused = pausedHere(here, one);
  const remove = () =>
    askFirst(
      `Remove ${shownName}?`,
      'They stop showing straight away. Their tips stay theirs.',
      'Remove',
      () =>
        take(async () => {
          const result = await removeMember(business.id, memberId);
          // 404: they had already left.
          if (!result.ok && result.status !== 404) return { refused: FAILED };
          here.reloadTeam();
          return { done: `${shownName} is no longer on your team` };
        }),
    );
  const keeps =
    share?.state === 'in_force' && share.businessPercent
      ? `Keeps ${100 - share.businessPercent}%`
      : 'Keeps all';
  return (
    <Screen
      title={shownName}
      small
      held={busy}
      testID="business-person"
      reads={[week, { reload: async () => here.reloadTeam() }]}
    >
      <View style={styles.who}>
        <Face name={shownName} size={96} />
        <Txt kind="lead" color={t.ink} center accessibilityRole="header">
          {shownName}
        </Txt>
        <Txt color={t.cardQuiet} center>
          {`@${one.profileHandle}, ${placeName(one.locationId)}`}
        </Txt>
      </View>
      <Shift here={here} one={one} paused={paused} />
      {theirs && (
        <Section foot="People choose whether you see their amounts.">
          <ValueRow label="Tips this week">{count(theirs.tips)}</ValueRow>
          <ValueRow label="Notes">{count(theirs.notes)}</ValueRow>
          <ValueRow label="Amount">
            {theirs.amountMinor !== undefined ? (
              <Money minor={theirs.amountMinor} />
            ) : (
              'Not shared'
            )}
          </ValueRow>
        </Section>
      )}
      <Section>
        {[
          share && (
            <ListRow
              key="share"
              title="Share of tips"
              value={share.state === 'pending' ? 'Waiting' : keeps}
              label={`Share of tips, ${share.state === 'pending' ? 'Waiting' : keeps}`}
              href={
                share.state === 'pending'
                  ? `${TEAM}/share`
                  : `${TEAM}/share/${memberId}`
              }
            />
          ),
          <ListRow
            key="code"
            title="Their code"
            href={`${TEAM}/${memberId}/code`}
          />,
        ].filter(Boolean)}
      </Section>
      <Section foot={problem} bad>
        <ListRow
          title="Remove from the team"
          ink="bad"
          busy={busy}
          onPress={remove}
        />
      </Section>
    </Screen>
  );
}

/** Whether they are on now. The switch moves at once; the answer then sets it, or puts it back. */
function Shift({
  here: { business, staff },
  one,
  paused,
}: {
  here: InBusiness;
  one: MemberRow;
  paused: boolean;
}) {
  const online = useOnline();
  // This press, until the team is read again (they may start or end a shift too).
  const [pressed, setPressed] = useState<{ of: MemberRow; on: boolean } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const on = pressed?.of === one ? pressed.on : one.onShift;
  const open = business.status === 'verified' && !paused;
  const change = async (next: boolean) => {
    setPressed({ of: one, on: next });
    setBusy(true);
    setProblem('');
    const result = await setMemberShift(business.id, one.memberId, next);
    setBusy(false);
    if (result.ok) {
      setPressed({ of: one, on: result.data.onShift });
      staff.reload();
      return;
    }
    buzz.refused();
    setPressed(null);
    setProblem(shiftProblem(result));
  };
  return (
    <Section
      bad={problem !== ''}
      foot={
        problem ||
        (paused
          ? 'Tips paused. Free doesn’t cover them now.'
          : open
            ? undefined
            : `Shifts start once ${business.name} is ${business.status === 'suspended' ? 'back on' : 'verified'}.`)
      }
    >
      <ListSwitch
        label="On shift"
        value={on}
        busy={busy}
        disabled={!online || (!on && !open)}
        onChange={(next) => void change(next)}
      />
    </Section>
  );
}

/** Their code here on its card, and that card as a picture or on paper. */
export const TheirCode = inBusiness('Their code', ACode);

function ACode(here: InBusiness) {
  const one = useOne(here);
  const { business, codes } = here;
  const code =
    codes.answer?.state === 'ready'
      ? codes.answer.codes.staff.find((row) => row.memberId === one?.memberId)
      : undefined;
  if (one === null) return <Left title={GONE} />;
  const why =
    one && pausedHere(here, one)
      ? 'Tips are paused here on the Free plan. Their code works again when you choose them.'
      : business.status === 'pending'
        ? 'Codes work once TipMe has checked the business.'
        : business.status === 'suspended'
          ? 'Codes don’t work while the business is paused.'
          : codes.answer?.state === 'ready' && !code
            ? 'It’s ready once their own TipMe page is live.'
            : null;
  if (why)
    return (
      <Screen title="Their code" small middle>
        <Alone icon="qr" title="Not working yet" body={why} />
      </Screen>
    );
  if (codes.answer && codes.answer.state !== 'ready')
    return (
      <Screen title="Their code" small>
        <LoadFailed onRetry={async () => codes.retry()} />
      </Screen>
    );
  if (!one || !code)
    return (
      <Screen title="Their code" small>
        <View accessible accessibilityLabel="Loading their code">
          <Bone height={340} />
        </View>
      </Screen>
    );
  return (
    <Screen title="Their code" small testID="business-person-code">
      <CodeCard
        top={`Tip ${one.shownName}`}
        foot={`${business.name}, ${here.placeName(one.locationId)}`}
        url={codeUrl(WEB_ORIGIN, code.path)}
        label={`${one.shownName}’s badge: QR code`}
        file={`tipme-${business.slug}-${one.profileHandle}-badge.png`}
      />
      <Button
        full
        kind="plain"
        label="Print"
        href={`/dashboard/business/codes/print?member=${one.memberId}`}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  who: { alignItems: 'center', gap: 3, marginTop: 8, marginBottom: 12 },
});
