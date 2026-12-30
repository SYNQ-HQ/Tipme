import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type {
  GivingAdminRow,
  GivingBranchRow,
  GivingInvitationRow,
  GivingOrganisationDetail,
} from '@tipme/contracts';
import { GIVING_PRO_ADMIN_LIMIT } from '@tipme/domain';
import {
  useGivingAdmins,
  type InvitedRole,
} from '@/app/dashboard/giving/sections/use-giving-admins';
import { useOnline } from '@/components/use-online';
import { announceGivingRolesChanged } from '@/lib/giving/setup-api';
import { roleLine } from '@/lib/redesign-giving';
import { invitedLine, roleDoes, whoLine } from '@/lib/redesign-giving-lists';
import { Field } from '~/ui/field';
import {
  Chips,
  Choices,
  Pair,
  Problem,
  Row,
  Slip,
  SwitchRow,
} from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { copyLink, say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Select } from './choose';
import {
  Acted,
  Ask,
  Caption,
  Full,
  HeldSheet,
  ListPanel,
  ListWait,
  Paused,
  SheetActs,
  Soft,
  useSheet,
  type Busy,
} from './parts';
import { shareLink } from './share';
import {
  cancelInvitation,
  noRoom,
  removePerson,
  useAsking,
  useMaySend,
} from './use-team';

type Open =
  | { kind: 'invite' | 'full' }
  /** Shown only once: closing it is the end of it. */
  | { kind: 'link'; link: string }
  | { kind: 'person' | 'remove'; person: GivingAdminRow }
  | { kind: 'cancel'; row: GivingInvitationRow };

/** Who helps run it, and who is asked to. Only the owner says who may withdraw. */
export function GivingPeople({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const router = useRouter();
  const list = useGivingAdmins(organisation, { keep: true });
  const online = useOnline();
  const sheet = useSheet<Open>();
  const { loaded, branchName, retry } = list;
  const reads = [{ reload: async () => retry() }];
  if (!loaded)
    return (
      <Screen title="People" testID="giving-people">
        <ListWait
          failed={loaded === null}
          label="Loading people"
          onRetry={retry}
        />
      </Screen>
    );
  const { id, name, plan } = organisation;
  const inside = loaded.admins.filter((person) => !person.paused);
  const outside = loaded.admins.filter((person) => person.paused);
  const free = plan === 'free';
  const full = noRoom(organisation, loaded.admins, list.open);
  const gone = (words: string) => {
    sheet.close();
    say(words);
    retry();
  };
  const row = (person: GivingAdminRow, i: number) => (
    <Row
      key={person.adminId}
      on="sheet"
      first={i === 0}
      title={`${person.name}${person.you ? ', you' : ''}`}
      small={whoLine(person, branchName(person.branchId))}
      onPress={
        person.role === 'owner'
          ? undefined
          : () => sheet.show({ kind: 'person', person })
      }
    />
  );
  const open = sheet.what;
  const remove = async (person: GivingAdminRow) => {
    const result = await removePerson(id, person);
    if ('refused' in result) return result.refused;
    if (!person.you) return gone(result.done);
    sheet.close();
    announceGivingRolesChanged();
    router.dismissAll();
    router.replace('/dashboard');
  };
  const cancel = async (invitation: GivingInvitationRow) => {
    const result = await cancelInvitation(id, invitation);
    if ('refused' in result) return result.refused;
    gone(result.done);
  };
  return (
    <Screen title="People" testID="giving-people" reads={reads}>
      {organisation.status === 'suspended' ? (
        // Nobody new, but anyone can still be stopped.
        <Paused what="invite people" name={name} />
      ) : (
        <Button
          label="Invite someone"
          icon="plus"
          kind="white"
          disabled={!online}
          onPress={() => sheet.show({ kind: full ? 'full' : 'invite' })}
        />
      )}
      <ListPanel>{inside.map(row)}</ListPanel>
      {outside.length > 0 && (
        <>
          <ListPanel title="Can’t get in now">{outside.map(row)}</ListPanel>
          <Caption>
            Giving Pro ended, and Giving Free has no room for them.
          </Caption>
        </>
      )}
      {list.open.length > 0 && (
        <ListPanel title="Waiting to join">
          {list.open.map((entry, i) => {
            const { who, words } = invitedLine(
              entry,
              branchName(entry.branchId),
            );
            return (
              <Acted key={entry.id} title={who} small={words} first={i === 0}>
                <Button
                  label="Cancel"
                  hint={`The invitation: ${who}`}
                  kind="quiet"
                  small
                  onPress={() => sheet.show({ kind: 'cancel', row: entry })}
                />
              </Acted>
            );
          })}
        </ListPanel>
      )}
      {free && outside.length === 0 && (
        <Caption>Giving Free covers the owner and one HQ admin.</Caption>
      )}
      <HeldSheet
        open={sheet.open}
        onClose={sheet.close}
        testID="giving-people-sheet"
        title={open ? titleOf(open, name) : ''}
      >
        {(busy) =>
          !open ? null : open.kind === 'full' ? (
            <Full
              organisation={organisation}
              owner={inside.find((person) => person.role === 'owner')?.name}
              onClose={sheet.close}
            >
              {`Remove them or cancel an invitation first, or get Giving Pro for up to ${GIVING_PRO_ADMIN_LIMIT} people.`}
            </Full>
          ) : open.kind === 'invite' ? (
            <Invite
              key={sheet.times}
              {...busy}
              organisation={organisation}
              roles={list.roles}
              branches={list.openBranches}
              onInvited={retry}
              onFull={() => {
                retry();
                sheet.show({ kind: 'full' });
              }}
              onLink={(link) => sheet.show({ kind: 'link', link })}
              onClose={sheet.close}
            />
          ) : open.kind === 'link' ? (
            <TheLink link={open.link} name={name} />
          ) : open.kind === 'person' ? (
            <Person
              key={sheet.times}
              {...busy}
              organisation={organisation}
              person={open.person}
              branch={branchName(open.person.branchId)}
              onSaved={() => {
                say('Saved');
                retry();
              }}
              onRemove={() =>
                sheet.show({ kind: 'remove', person: open.person })
              }
            />
          ) : open.kind === 'remove' ? (
            <Ask
              key={sheet.times}
              {...busy}
              yes={open.person.you ? 'Stop helping' : 'Remove them'}
              no={open.person.you ? 'Stay' : 'Keep them'}
              run={() => remove(open.person)}
              onClose={sheet.close}
            >
              {open.person.you
                ? `You can’t open ${name} any more. This happens straight away. To come back, you need a new invitation.`
                : `They can’t open ${name} any more. This happens straight away.`}
            </Ask>
          ) : open.kind !== 'cancel' ? null : (
            <Ask
              key={sheet.times}
              {...busy}
              yes="Cancel it"
              no="Keep it"
              run={() => cancel(open.row)}
              onClose={sheet.close}
            >
              It stops working straight away.
            </Ask>
          )
        }
      </HeldSheet>
    </Screen>
  );
}

function titleOf(open: Open, name: string): string {
  switch (open.kind) {
    case 'full':
      return 'Giving Free covers one HQ admin';
    case 'invite':
      return 'Invite someone';
    case 'link':
      return 'Your link is ready';
    case 'person':
      return open.person.name;
    case 'remove':
      return open.person.you
        ? `Stop helping run ${name}?`
        : `Remove ${open.person.name}?`;
    case 'cancel':
      return 'Cancel this invitation?';
  }
}

/** What someone can do, and whether they may withdraw. */
function Person({
  organisation,
  person,
  branch,
  onSaved,
  onRemove,
  busy,
  setBusy,
}: Busy & {
  organisation: GivingOrganisationDetail;
  person: GivingAdminRow;
  branch: string;
  onSaved: () => void;
  onRemove: () => void;
}) {
  const { on, problem, change } = useMaySend({
    organisationId: organisation.id,
    person,
    setBusy,
    onSaved,
  });
  const { role } = person;
  if (role === 'owner') return null;
  return (
    <>
      <Soft>{whoLine({ role, mayWithdraw: false }, branch)}</Soft>
      <Soft>
        {person.paused ? 'They can’t get in on Giving Free.' : roleDoes(role)}
      </Soft>
      {role === 'hq_admin' &&
        !person.paused &&
        (organisation.role === 'owner' ? (
          <>
            <SwitchRow
              label="Can withdraw"
              small="They can send gifts to your organisation’s bank. They can’t change the bank."
              on="sheet"
              first
              value={on}
              busy={busy}
              onChange={(next) => void change(next)}
            />
            <Problem>{problem}</Problem>
          </>
        ) : (
          <Pair label="Can withdraw">{on ? 'Yes' : 'No'}</Pair>
        ))}
      <SheetActs>
        <Button
          label={person.you ? 'Stop helping here' : 'Remove'}
          kind="quiet"
          full
          disabled={busy}
          onPress={onRemove}
        />
      </SheetActs>
    </>
  );
}

/** Asking someone to help. They use their own TipMe account. */
function Invite({
  organisation,
  roles,
  branches,
  onInvited,
  onFull,
  onLink,
  onClose,
  busy,
  setBusy,
}: Busy & {
  organisation: GivingOrganisationDetail;
  roles: readonly InvitedRole[];
  branches: GivingBranchRow[];
  onInvited: () => void;
  onFull: () => void;
  onLink: (link: string) => void;
  onClose: () => void;
}) {
  const free = organisation.plan === 'free';
  /** Who was just asked, by email. */
  const [made, setMade] = useState<string | null>(null);
  const asking = useAsking({
    organisation,
    branches,
    setBusy,
    onAsked: (asked) => {
      if (asked === 'full') return onFull();
      onInvited();
      if (asked.kind === 'link') onLink(asked.link);
      else setMade(asked.email);
    },
  });
  const { role, by, noBranch, wrong } = asking;
  if (made)
    return (
      <View accessibilityLiveRegion="polite">
        <Slip title="Invitation sent">{`${made} has 7 days to answer.`}</Slip>
        <SheetActs>
          <Button
            label="Invite someone else"
            full
            onPress={() => {
              // Giving Free has one place, and that invitation holds it.
              if (free) return onFull();
              setMade(null);
              asking.setEmail('');
            }}
          />
          <Button label="Done" kind="quiet" full onPress={onClose} />
        </SheetActs>
      </View>
    );
  return (
    <>
      <Choices
        label="They’ll be"
        options={roles.map((option) => ({
          id: option,
          label: roleLine(option) ?? '',
          small: roleDoes(option),
        }))}
        value={role}
        onChange={asking.setRole}
      />
      {free && <Soft>Giving Pro adds Branch admin, Finance and Viewer.</Soft>}
      {role === 'branch_admin' && (
        <>
          <Select
            label="Which branch"
            options={branches.map((branch) => ({
              id: branch.id,
              label: branch.name,
            }))}
            value={asking.branchId}
            onChange={asking.setBranchId}
          />
          {noBranch !== '' && !wrong.branch && <Soft>{noBranch}</Soft>}
          <Problem>{wrong.branch}</Problem>
        </>
      )}
      <View style={styles.by}>
        <Chips
          label="Invite them by"
          on="sheet"
          fill
          options={[
            { id: 'email', label: 'Email' },
            { id: 'link', label: 'Link' },
          ]}
          value={by}
          onChange={asking.setBy}
        />
      </View>
      {by === 'email' ? (
        <Field
          label="Their email"
          keyboardType="email-address"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          maxLength={254}
          value={asking.email}
          editable={!busy}
          problem={wrong.email || undefined}
          onChangeText={asking.setEmail}
        />
      ) : (
        <Soft>Send it in any chat. It works for one person.</Soft>
      )}
      <Problem>{wrong.form}</Problem>
      <SheetActs>
        <Button
          label={by === 'link' ? 'Make a link' : 'Send invitation'}
          full
          busy={busy}
          onPress={() => void asking.send()}
        />
      </SheetActs>
    </>
  );
}

/** The link, shown this once. */
function TheLink({ link, name }: { link: string; name: string }) {
  const t = useTheme();
  return (
    <>
      <Soft>
        It works once, for 7 days. You won’t see it again after you close this,
        so send it now.
      </Soft>
      <View style={[styles.link, { backgroundColor: t.sheetTile }]}>
        <Txt weight={700} color={t.sheetInk} selectable>
          {link.replace(/^https?:\/\//, '')}
        </Txt>
      </View>
      <SheetActs>
        <Button
          label="Share"
          full
          onPress={() =>
            void shareLink(
              link,
              `${name} invites you to help run their giving on TipMe.`,
            )
          }
        />
        <Button
          label="Copy link"
          kind="quiet"
          full
          onPress={() => void copyLink(link)}
        />
      </SheetActs>
    </>
  );
}

const styles = StyleSheet.create({
  by: { marginTop: 18 },
  link: { marginTop: 14, padding: 14, borderRadius: 16 },
});
