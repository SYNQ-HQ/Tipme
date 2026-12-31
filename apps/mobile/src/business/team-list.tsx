import { useRouter } from 'expo-router';
import type { InvitationRow, ManagerRow, MemberRow } from '@tipme/contracts';
import { OWNER_CANCELLED } from '@/lib/business/owner-code-words';
import { useOpenRow } from '~/pad/beside';
import { FirstOf } from '~/pad/two';
import { ListRow, Section } from '~/ui/list';
import { Alone, Face, LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { soonDay } from './days';
import { limitsNow } from './parts';
import { Person } from './person';
import { inBusiness, type InBusiness } from './place';
import { invited } from './team-words';

export const TEAM = '/dashboard/business/team';
const INVITE = '/dashboard/business/invite';
const FACE = 40;

/** Everyone who works here, by place; who is asked to join; and who runs it. */
export const Team = inBusiness('Team', Drawn, { small: false });

/** The list; on an iPad, where it keeps its place, the first of them open beside it. */
export const TeamBeside = () => (
  <FirstOf
    list={<Team />}
    draw={(memberId) => <Person key={memberId} memberId={memberId} />}
  />
);
/** Which row of the list an address is in: people by themselves, the others by what kind they are. */
export function teamRow(path: string): string | null | undefined {
  if (path === TEAM) return null;
  if (!path.startsWith(`${TEAM}/`)) return undefined;
  const [kind = '', id] = path.slice(TEAM.length + 1).split('/');
  return /^(manager|invitation)$/.test(kind) ? `${kind}/${id}` : kind;
}

function Drawn(here: InBusiness) {
  const { business, staff, invitations, managers, placeName, owner } = here;
  const router = useRouter();
  const { members } = staff;
  const limits = limitsNow(business);
  const free = limits?.overLimit ? limits : null;
  const paused =
    members?.filter((one) => free?.pausedMemberIds.includes(one.memberId)) ??
    [];
  const byPlace = business.locations.map((place) => ({
    place,
    at:
      members?.filter(
        (one) => one.locationId === place.id && !paused.includes(one),
      ) ?? [],
  }));
  // On an iPad, who is open beside the list.
  const first = [...byPlace.flatMap(({ at }) => at), ...paused][0];
  const open = useOpenRow(first?.memberId ?? null, !first);
  const asks = business.status !== 'suspended';
  const reads = [
    { reload: async () => here.reloadTeam() },
    { reload: async () => managers.reload() },
  ];
  const waiting = invitations.rows ?? [];
  const page = {
    title: 'Team',
    testID: 'business-team',
    reads,
    act: asks
      ? {
          label: 'Invite someone',
          icon: 'plus' as const,
          onPress: () => router.push(INVITE as never),
        }
      : null,
  };
  if (members === null)
    return (
      <Screen {...page}>
        <LoadFailed onRetry={async () => here.reloadTeam()} />
      </Screen>
    );
  if (members === undefined)
    return (
      <Screen {...page}>
        <Section inset="face">
          <RowBones rows={5} faces label="Loading your team" />
        </Section>
      </Screen>
    );
  const person = (one: MemberRow) => {
    const small = one.onShift ? 'On shift' : `@${one.profileHandle}`;
    return (
      <ListRow
        key={one.memberId}
        before={<Face name={one.shownName} size={FACE} />}
        title={one.shownName}
        small={small}
        label={`${one.shownName}, ${small}`}
        href={`${TEAM}/${one.memberId}`}
        open={open === one.memberId}
      />
    );
  };
  return (
    <Screen {...page}>
      {members.length === 0 && (
        <Alone
          icon="person"
          title="Nobody here yet"
          body="Invite the people your customers want to thank."
        >
          {asks && (
            <Button kind="purple" label="Invite someone" href={INVITE} />
          )}
        </Alone>
      )}
      {byPlace.map(
        ({ place, at }) =>
          at.length > 0 && (
            <Section key={place.id} name={place.name} inset="face">
              {at.map(person)}
            </Section>
          ),
      )}
      {paused.length > 0 && (
        <Section
          name="Tips paused"
          inset="face"
          foot="They’re still on your team, and their own pages still take tips."
        >
          {paused.map(person)}
        </Section>
      )}
      {free && owner && (
        <Section foot={`Free covers ${free.staffLimit} staff.`}>
          <ListRow
            title="Change who takes tips"
            ink="link"
            href="/dashboard/business/free"
          />
        </Section>
      )}
      {invitations.rows === null && (
        <Notice
          body="The open invitations didn’t load."
          action={{ label: 'Try again', onPress: invitations.reload }}
        />
      )}
      {waiting.length > 0 && (
        <Section name="Invited" inset="face">
          {waiting.map((row) => (
            <Waiting
              key={row.id}
              row={row}
              place={placeName(row.locationId)}
              open={open === `invitation/${row.id}`}
            />
          ))}
        </Section>
      )}
      {invitations.cancelled.length > 0 && (
        <Section
          name="Owners to invite again"
          inset="face"
          foot={OWNER_CANCELLED}
        >
          {invitations.cancelled.map((row) => (
            <ListRow
              key={row.id}
              before={<Face size={FACE} />}
              title={invited(row)}
              value="Send again"
              label={`${invited(row)}, Send again`}
              href={`${INVITE}?again=${row.id}`}
            />
          ))}
        </Section>
      )}
      <Section
        name="Runs it"
        inset="face"
        bare={managers.rows === null}
        testID="business-managers"
      >
        {managers.rows === null ? (
          <Notice
            body="Who runs it didn’t load."
            action={{ label: 'Try again', onPress: managers.reload }}
          />
        ) : managers.rows === undefined ? (
          <RowBones rows={1} faces label="Loading who runs it" />
        ) : (
          managers.rows.map((row) => (
            <Runs
              key={row.managerId}
              row={row}
              place={placeName(row.locationId)}
              opens={owner && !row.you}
              open={open === `manager/${row.managerId}`}
            />
          ))
        )}
      </Section>
      {staff.shares && members.length > 0 && (
        <Section>
          <ListRow
            title="Share of tips"
            href={`${TEAM}/share`}
            open={open === 'share'}
          />
        </Section>
      )}
    </Screen>
  );
}

function Waiting({
  row,
  place,
  open,
}: {
  row: InvitationRow;
  place: string;
  open: boolean;
}) {
  const until = `Works until ${soonDay(row.expiresAt)}`;
  const small = place ? `${place}. ${until}` : until;
  return (
    <ListRow
      before={<Face size={FACE} />}
      title={invited(row)}
      small={small}
      value="Waiting"
      label={`${invited(row)}, ${small}, Waiting`}
      href={`${TEAM}/invitation/${row.id}`}
      open={open}
    />
  );
}

function Runs({
  row,
  place,
  opens,
  open,
}: {
  row: ManagerRow;
  place: string;
  /** Pressed, it leads to them. */
  opens: boolean;
  /** On an iPad: they are open beside the list. */
  open: boolean;
}) {
  const name = `${row.name}${row.you ? ', you' : ''}`;
  const role = row.role === 'owner' ? 'Owner' : 'Manager';
  return (
    <ListRow
      before={<Face name={row.name} size={FACE} />}
      title={name}
      small={place || undefined}
      value={role}
      label={[name, place, role].filter(Boolean).join(', ')}
      href={opens ? `${TEAM}/manager/${row.managerId}` : undefined}
      open={open}
    />
  );
}
