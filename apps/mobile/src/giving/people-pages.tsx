import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import type { GivingAdminRow } from '@tipme/contracts';
import { useOnline } from '@/components/use-online';
import { announceGivingRolesChanged } from '@/lib/giving/setup-api';
import { roleLine } from '@/lib/redesign-giving';
import { invitedLine, roleDoes } from '@/lib/redesign-giving-lists';
import { soonDay } from '~/business/days';
import { askFirst, Left, useTakeAway } from '~/business/team-pages';
import { useOpenRow } from '~/pad/beside';
import { FirstOf } from '~/pad/two';
import { ListRow, ListSwitch, Section, ValueRow } from '~/ui/list';
import { Face } from '~/ui/parts';
import { buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { ListWait } from './lists';
import { inGiving, usePeople, type InGiving, type People } from './place';
import { cancelInvitation, removePerson, useMaySend } from './use-team';

const AT = '/dashboard/giving';
export const PEOPLE = `${AT}/people`;
const FACE = 40;
type Loaded = NonNullable<People['loaded']>;
type Drawn = InGiving & { list: People; loaded: Loaded };

/** One of the pages about who helps run it, once they are read. */
const ofPeople = <Own extends object = object>(
  title: string,
  Draw: (all: Drawn & Own) => React.ReactNode,
) =>
  inGiving<Own>(
    title,
    (here) => {
      const list = usePeople();
      return list?.loaded ? (
        <Draw {...here} list={list} loaded={list.loaded} />
      ) : (
        <ListWait
          title={title}
          list={
            list && {
              rows: list.loaded === null ? null : undefined,
              retry: list.retry,
            }
          }
        />
      );
    },
    { part: 'people' },
  );

/** Whose page it is: in the address, or given beside the list with none there. */
type Row = { rowId?: string };
function useRowId({ rowId }: Row): string {
  const { id } = useLocalSearchParams<{ id: string }>();
  return rowId ?? id;
}

const nameOf = ({ name, you }: GivingAdminRow) =>
  `${name}${you ? ', you' : ''}`;

/** Who helps run it, and who is asked to. */
export const AllPeople = ofPeople('People', Everyone);
/** On an iPad, where the list keeps its place, the first of them who can be changed open beside it. */
export const PeopleBeside = () => (
  <FirstOf
    list={<AllPeople />}
    draw={(row) =>
      row.startsWith(ASKED) ? (
        <OneInvitation key={row} rowId={row.slice(ASKED.length)} />
      ) : (
        <OnePerson key={row} rowId={row} />
      )
    }
  />
);
const ASKED = 'invitation/';
/** Which row of the list an address is in. */
export const personRow = (path: string): string | null | undefined =>
  path === PEOPLE
    ? null
    : path.startsWith(`${PEOPLE}/`)
      ? path.slice(PEOPLE.length + 1)
      : undefined;

function Everyone({ organisation, list, loaded }: Drawn) {
  const router = useRouter();
  const online = useOnline();
  const { name, status } = organisation;
  const paused = status === 'suspended';
  const inside = loaded.admins.filter((person) => !person.paused);
  const outside = loaded.admins.filter((person) => person.paused);
  const helper = [...inside, ...outside].find(({ role }) => role !== 'owner');
  const asked = list.open[0];
  const first = helper?.adminId ?? (asked ? `${ASKED}${asked.id}` : null);
  const beside = useOpenRow(first, !first);
  const row = (person: GivingAdminRow) => {
    const role = roleLine(person.role) ?? 'Owner';
    const small =
      person.role === 'branch_admin'
        ? list.branchName(person.branchId)
        : person.role === 'hq_admin' && person.mayWithdraw && !person.paused
          ? 'Can withdraw'
          : '';
    return (
      <ListRow
        key={person.adminId}
        before={<Face name={person.name} size={FACE} />}
        title={nameOf(person)}
        small={small || undefined}
        value={role}
        label={[nameOf(person), small, role].filter(Boolean).join(', ')}
        href={
          person.role === 'owner' ? undefined : `${AT}/people/${person.adminId}`
        }
        open={beside === person.adminId}
      />
    );
  };
  return (
    <Screen
      title="People"
      small
      testID="giving-people"
      reads={[{ reload: async () => list.retry() }]}
      act={
        // Nobody new, but anyone can still be stopped.
        paused
          ? null
          : {
              label: 'Invite someone',
              icon: 'plus',
              disabled: !online,
              onPress: () => router.push(`${AT}/invite` as never),
            }
      }
    >
      <Section
        inset="face"
        foot={
          paused
            ? `You can’t invite people while TipMe has paused ${name}.`
            : undefined
        }
      >
        {inside.map(row)}
      </Section>
      {outside.length > 0 && (
        <Section
          name="Can’t get in now"
          inset="face"
          foot="Giving Pro ended, and Giving Free has no room for them."
        >
          {outside.map(row)}
        </Section>
      )}
      {list.open.length > 0 && (
        <Section name="Invited" inset="face">
          {list.open.map((entry) => {
            const { who, words } = invitedLine(
              entry,
              list.branchName(entry.branchId),
            );
            return (
              <ListRow
                key={entry.id}
                before={<Face size={FACE} />}
                title={who}
                small={words}
                label={`${who}, ${words}`}
                href={`${AT}/people/invitation/${entry.id}`}
                open={beside === `${ASKED}${entry.id}`}
              />
            );
          })}
        </Section>
      )}
    </Screen>
  );
}

/** Someone who helps: what they can do, whether they may withdraw, and stopping them. */
export const OnePerson = ofPeople<Row>('', (all) => {
  const id = useRowId(all);
  const person = all.loaded.admins.find((one) => one.adminId === id);
  return person && person.role !== 'owner' ? (
    <Person key={id} {...all} person={person} role={person.role} />
  ) : (
    <Left title="They don’t help run this any more" />
  );
});

function Person({
  organisation,
  list,
  person,
  role,
}: Drawn & {
  person: GivingAdminRow;
  role: Exclude<GivingAdminRow['role'], 'owner'>;
}) {
  const router = useRouter();
  const [saving, setBusy] = useState(false);
  const { busy, problem, take } = useTakeAway();
  const { id, name } = organisation;
  const may = useMaySend({
    organisationId: id,
    person,
    setBusy,
    onSaved: () => {
      say('Saved');
      list.retry();
    },
  });
  const branch = list.branchName(person.branchId);
  const leave = async () => {
    const result = await removePerson(id, person);
    if ('refused' in result) return result;
    // Nothing of it is theirs to see any more.
    announceGivingRolesChanged();
    buzz.done();
    router.dismissTo('/dashboard/(tabs)/(home)' as never);
    return null;
  };
  const remove = () =>
    person.you
      ? askFirst(
          `Stop helping run ${name}?`,
          'You can’t open it any more. To come back, you need a new invitation.',
          'Stop helping',
          () => take(leave),
          'Stay',
        )
      : askFirst(
          `Remove ${person.name}?`,
          `They can’t open ${name} any more.`,
          'Remove',
          () =>
            take(async () => {
              const result = await removePerson(id, person);
              if ('done' in result) list.retry();
              return result;
            }),
        );
  return (
    <Screen
      title={person.name}
      small
      held={busy || saving}
      testID="giving-person"
    >
      <Section
        foot={
          person.paused ? 'They can’t get in on Giving Free.' : roleDoes(role)
        }
      >
        {[
          <ValueRow key="role" label="Role">
            {roleLine(role)}
          </ValueRow>,
          branch && (
            <ValueRow key="branch" label="Branch">
              {branch}
            </ValueRow>
          ),
        ].filter(Boolean)}
      </Section>
      {role === 'hq_admin' && !person.paused && (
        <Section
          foot={
            may.problem ||
            'To your organisation’s bank only. They can’t change the bank.'
          }
          bad={may.problem !== ''}
        >
          {organisation.role === 'owner' ? (
            <ListSwitch
              label="Can withdraw"
              value={may.on}
              busy={saving}
              onChange={(next) => void may.change(next)}
            />
          ) : (
            <ValueRow label="Can withdraw">{may.on ? 'Yes' : 'No'}</ValueRow>
          )}
        </Section>
      )}
      <Section foot={problem} bad>
        <ListRow
          title={person.you ? 'Stop helping here' : 'Remove'}
          ink="bad"
          busy={busy}
          onPress={remove}
        />
      </Section>
    </Screen>
  );
}

/** Someone asked to help who hasn't answered. */
export const OneInvitation = ofPeople<Row>('Invitation', AnInvitation);

function AnInvitation({ organisation, list, rowId }: Drawn & Row) {
  const id = useRowId({ rowId });
  const { busy, problem, take } = useTakeAway();
  const row = list.open.find((one) => one.id === id);
  if (!row) return <Left title="This invitation isn’t open any more" />;
  const branch = list.branchName(row.branchId);
  const cancel = () =>
    askFirst(
      'Cancel this invitation?',
      'It stops working straight away.',
      'Cancel invitation',
      () =>
        take(async () => {
          const result = await cancelInvitation(organisation.id, row);
          if ('done' in result) list.retry();
          return result;
        }),
      'Keep it',
    );
  return (
    <Screen
      title={invitedLine(row, '').who}
      small
      held={busy}
      testID="giving-invited"
    >
      <Section>
        {[
          <ValueRow key="role" label="Role">
            {roleLine(row.role)}
          </ValueRow>,
          branch && (
            <ValueRow key="branch" label="Branch">
              {branch}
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
