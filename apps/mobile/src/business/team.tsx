import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import type {
  BusinessDetail,
  InvitationRow,
  ManagerRow,
  MemberRow,
} from '@tipme/contracts';
import { useStaff } from '@/components/dashboard-poster/business/use-business-poster';
import {
  useCodes,
  useInvitations,
} from '@/components/dashboard-redesign/business-reads';
import { removeMember, revokeInvitation } from '@/lib/business/members-api';
import { OWNER_CANCELLED } from '@/lib/business/owner-code-words';
import {
  announceRolesChanged,
  listManagers,
  removeManager,
} from '@/lib/business/setup-api';
import { useBusinessLive } from '@/lib/business/use-business-live';
import { stageDay } from '@/lib/referral-dates';
import { Bones, Panel, Row, Tag } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Quiet } from '~/withdraw/parts';
import { usePull } from './again';
import { FreeChoice } from './free';
import { InviteStep } from './invite';
import type { PartProps } from './page';
import { Caption, Lead, limitsNow, Line, ListPanel } from './parts';
import { Ask, FAILED, Flow, Step } from './sheets';
import { StaffBadge } from './sign-picture';
import { StaffWait } from './today';

function useManagers(businessId: string) {
  const [rows, setRows] = useState<ManagerRow[] | null | undefined>();
  const reload = useCallback(() => {
    void listManagers(businessId).then((result) =>
      setRows((shown) => (result.ok ? result.data : (shown ?? null))),
    );
  }, [businessId]);
  useEffect(reload, [reload]);
  useBusinessLive(reload);
  return { rows, reload };
}

type Open =
  | { kind: 'invite'; again?: InvitationRow }
  | { kind: 'choose' }
  | { kind: 'person'; person: MemberRow }
  | { kind: 'remove'; person: MemberRow }
  | { kind: 'cancel'; row: InvitationRow }
  | { kind: 'manager'; row: ManagerRow };

const invited = (row: InvitationRow) =>
  row.target === 'email'
    ? (row.email ?? 'By email')
    : row.target === 'user'
      ? row.handle
        ? `@${row.handle}`
        : 'A TipMe page'
      : 'A link you made';
const roleOf = (row: InvitationRow) =>
  row.kind === 'staff' ? 'Staff' : row.role === 'owner' ? 'Owner' : 'Manager';

/** Everyone who works here, who is asked to join, and who runs it. */
export function BusinessTeam({ business, page }: PartProps) {
  const t = useTheme();
  const owner = business.you.role === 'owner';
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const staff = useStaff(business);
  const invitations = useInvitations(business.id);
  const managers = useManagers(business.id);
  const codes = useCodes(business);
  usePull(staff.reload);
  usePull(invitations.reload);
  usePull(managers.reload);
  usePull(codes.retry);
  const placeName = (id?: string) =>
    business.locations.find((place) => place.id === id)?.name ?? '';
  const limits = limitsNow(business);
  const free = limits?.overLimit ? limits : null;
  const { members } = staff;
  const paused = (members ?? []).filter((person) =>
    free?.pausedMemberIds.includes(person.memberId),
  );
  const taking = (members ?? []).filter((person) => !paused.includes(person));
  const { usage } = business;
  const changed = (words: string) => {
    close();
    say(words);
    staff.reload();
    invitations.reload();
    page.refresh();
  };
  const row = (person: MemberRow, i: number) => (
    <Row
      key={person.memberId}
      on="sheet"
      first={i === 0}
      title={person.shownName}
      small={`@${person.profileHandle}, ${placeName(person.locationId)}`}
      end={
        person.onShift && (
          <Tag tone="good" on="sheet">
            On today
          </Tag>
        )
      }
      chev
      onPress={() => setOpen({ kind: 'person', person })}
    />
  );

  return (
    <>
      {business.status !== 'suspended' && (
        <Button
          label="Invite someone"
          kind="white"
          small
          onPress={() => setOpen({ kind: 'invite' })}
        />
      )}
      {!members ? (
        <StaffWait staff={staff} />
      ) : members.length === 0 ? (
        <Lead
          title="Nobody has joined yet"
          body="Invite someone by email, a link, or their TipMe username."
        />
      ) : (
        <>
          <ListPanel title={free ? 'Taking tips' : 'Staff'}>
            {taking.map(row)}
            {free && owner && (
              <Row
                on="sheet"
                first={taking.length === 0}
                title="Change who takes tips"
                small={`Free covers ${free.staffLimit} staff`}
                onPress={() => setOpen({ kind: 'choose' })}
              />
            )}
          </ListPanel>
          {paused.length > 0 && (
            <>
              <ListPanel title="Tips paused">{paused.map(row)}</ListPanel>
              <Caption>
                They’re still on your team, and their own pages still take tips.
              </Caption>
            </>
          )}
        </>
      )}
      {invitations.rows === null && (
        <View accessibilityLiveRegion="polite">
          <Caption>The open invitations didn’t load.</Caption>
          <Button
            label="Try again"
            hint="The open invitations"
            kind="ground"
            small
            onPress={invitations.reload}
          />
        </View>
      )}
      {invitations.rows && invitations.rows.length > 0 && (
        <ListPanel title="Waiting to join">
          {invitations.rows.map((entry, i) => (
            <Line
              key={entry.id}
              first={i === 0}
              title={invited(entry)}
              small={`${roleOf(entry)}${entry.locationId ? ` at ${placeName(entry.locationId)}` : ''}. Works until ${stageDay(entry.expiresAt)}`}
            >
              <Button
                label="Cancel"
                hint={`The invitation: ${invited(entry)}`}
                kind="quiet"
                small
                onPress={() => setOpen({ kind: 'cancel', row: entry })}
              />
            </Line>
          ))}
        </ListPanel>
      )}
      {invitations.cancelled.length > 0 && (
        <ListPanel title="Owners to invite again">
          <Quiet>{OWNER_CANCELLED}</Quiet>
          {invitations.cancelled.map((entry, i) => (
            <Line
              key={entry.id}
              first={i === 0}
              title={invited(entry)}
              small="Owner. Cancelled"
            >
              <Button
                label="Send again"
                hint={`To ${invited(entry)}`}
                kind="quiet"
                small
                onPress={() => setOpen({ kind: 'invite', again: entry })}
              />
            </Line>
          ))}
        </ListPanel>
      )}
      <Panel title="Who runs it">
        {managers.rows === undefined ? (
          <Bones on="sheet" label="Loading who runs it" heights={[44]} />
        ) : managers.rows === null ? (
          <View accessibilityLiveRegion="polite">
            <Quiet>This didn’t load.</Quiet>
            <TextButton
              label="Try again"
              color={t.sheetLink}
              onPress={managers.reload}
            />
          </View>
        ) : (
          <>
            {managers.rows.map((entry, i) => (
              <Line
                key={entry.managerId}
                first={i === 0}
                title={`${entry.name}${entry.you ? ', you' : ''}`}
                small={
                  entry.role === 'owner'
                    ? 'Owner'
                    : `Manager at ${placeName(entry.locationId)}`
                }
              >
                {owner && (entry.role !== 'owner' || entry.you) && (
                  <Button
                    label={entry.you ? 'Step down' : 'Remove'}
                    hint={entry.you ? undefined : entry.name}
                    kind="quiet"
                    small
                    onPress={() => setOpen({ kind: 'manager', row: entry })}
                  />
                )}
              </Line>
            ))}
            {owner &&
              managers.rows.some(
                (entry) => entry.role === 'owner' && !entry.you,
              ) && (
                <>
                  <Quiet>
                    To remove another owner, ask TipMe. We check with both of
                    you first.
                  </Quiet>
                  <TextButton
                    label="Ask TipMe"
                    color={t.sheetLink}
                    href="/dashboard/help"
                  />
                </>
              )}
          </>
        )}
      </Panel>
      {usage && usage.plan === 'free' && !free && (
        <Caption>
          {`${usage.staff.used} of ${usage.staff.limit} staff on Free, with invitations.`}
        </Caption>
      )}

      <Flow
        onClose={close}
        step={
          open && (
            <TeamStep
              // Another question starts afresh.
              key={open.kind}
              open={open}
              business={business}
              members={members ?? []}
              paused={paused}
              codes={codes}
              placeName={placeName}
              setOpen={setOpen}
              changed={changed}
              onChosen={(next) => {
                page.onChange(next);
                close();
                say('Saved');
              }}
              onInvited={() => {
                invitations.reload();
                page.refresh();
              }}
              onSteppedDown={() => {
                managers.reload();
                announceRolesChanged();
              }}
              reloadManagers={managers.reload}
              limits={limits}
            />
          )
        }
      />
    </>
  );
}

function TeamStep({
  open,
  business,
  members,
  paused,
  codes,
  limits,
  placeName,
  setOpen,
  changed,
  onChosen,
  onInvited,
  onSteppedDown,
  reloadManagers,
}: {
  open: Open;
  business: BusinessDetail;
  members: MemberRow[];
  paused: MemberRow[];
  codes: ReturnType<typeof useCodes>;
  limits: ReturnType<typeof limitsNow>;
  placeName: (id?: string) => string;
  setOpen: (open: Open | null) => void;
  changed: (words: string) => void;
  onChosen: (next: BusinessDetail) => void;
  onInvited: () => void;
  onSteppedDown: () => void;
  reloadManagers: () => void;
}) {
  const close = () => setOpen(null);
  switch (open.kind) {
    case 'invite':
      return (
        <InviteStep
          business={business}
          start={open.again}
          onClose={close}
          onInvited={onInvited}
        />
      );
    case 'choose':
      return limits ? (
        <FreeChoice
          business={business}
          free={limits}
          members={members}
          onSaved={onChosen}
        />
      ) : null;
    case 'person': {
      const { person } = open;
      return (
        <Step title={person.shownName}>
          <Quiet>{`@${person.profileHandle}, ${placeName(person.locationId)}`}</Quiet>
          <PersonCode
            business={business}
            person={person}
            paused={paused.some((one) => one.memberId === person.memberId)}
            codes={codes}
          />
          <Button
            full
            kind="quiet"
            label="Remove from the team"
            onPress={() => setOpen({ kind: 'remove', person })}
            style={{ marginTop: 8 }}
          />
        </Step>
      );
    }
    case 'remove':
      return (
        <Ask
          title={`Remove ${open.person.shownName}?`}
          words="They stop showing straight away. Their tips stay theirs."
          yes="Remove"
          no="Keep them"
          onClose={close}
          run={async () => {
            const result = await removeMember(
              business.id,
              open.person.memberId,
            );
            // 404: they had already left.
            if (!result.ok && result.status !== 404) return FAILED;
            changed(`${open.person.shownName} is no longer on your team`);
          }}
        />
      );
    case 'cancel':
      return (
        <Ask
          title="Cancel this invitation?"
          words="It stops working straight away."
          yes="Cancel it"
          no="Keep it"
          onClose={close}
          run={async () => {
            const result = await revokeInvitation(business.id, open.row.id);
            if (result.ok) return changed('Invitation cancelled');
            // Answered while this was open: the list says what became of it.
            if (result.status !== 404 && result.status !== 409) return FAILED;
            changed('That invitation was already answered');
          }}
        />
      );
    case 'manager': {
      const { row } = open;
      return (
        <Ask
          title={
            row.you ? `Stop running ${business.name}?` : `Remove ${row.name}?`
          }
          words={
            row.you
              ? 'Another owner can invite you again.'
              : `They can’t manage ${placeName(row.locationId)} any more.`
          }
          yes={row.you ? 'Step down' : 'Remove'}
          no={row.you ? 'Stay' : 'Keep them'}
          onClose={close}
          run={async () => {
            const result = await removeManager(business.id, row.managerId);
            if (!result.ok && result.status !== 404)
              return result.code === 'BUSINESS_LAST_OWNER'
                ? 'You’re the only owner. Invite another owner first.'
                : FAILED;
            changed(row.you ? 'You stepped down' : 'Removed');
            if (row.you) onSteppedDown();
            else reloadManagers();
          }}
        />
      );
    }
  }
}

/** Their badge to print or save, or why there is none now. */
function PersonCode({
  business,
  person,
  paused,
  codes: { answer, retry },
}: {
  business: BusinessDetail;
  person: MemberRow;
  paused: boolean;
  codes: ReturnType<typeof useCodes>;
}) {
  const t = useTheme();
  if (paused)
    return (
      <Quiet>
        Tips are paused here on the Free plan. Their badge works again when you
        renew or choose them.
      </Quiet>
    );
  if (business.status !== 'verified') return null;
  if (!answer)
    return <Bones on="sheet" label="Loading their badge" heights={[200]} />;
  if (answer.state !== 'ready')
    return (
      <View accessibilityLiveRegion="polite">
        <Quiet>Their badge didn’t load.</Quiet>
        <TextButton label="Try again" color={t.sheetLink} onPress={retry} />
      </View>
    );
  const code = answer.codes.staff.find(
    (entry) => entry.memberId === person.memberId,
  );
  if (!code)
    return (
      <Quiet>Their badge is ready once their own TipMe page is live.</Quiet>
    );
  return (
    <StaffBadge
      path={code.path}
      name={person.shownName}
      business={business.name}
      label={`${person.shownName}’s badge`}
      fileName={`tipme-${business.slug}-${person.profileHandle}-badge.png`}
    />
  );
}
