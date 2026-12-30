import { useState } from 'react';
import { roleLine } from '@/lib/redesign-giving';
import { roleDoes } from '@/lib/redesign-giving-lists';
import { useOnline } from '@/components/use-online';
import { Flow, type FlowPage } from '~/shell/flow';
import { useSheetLeave } from '~/shell/sheet-leave';
import { ListField, ListPick, Section } from '~/ui/list';
import { Alone, LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { PullRow } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { OnSheet } from '~/ui/theme';
import { copyLink, say } from '~/ui/toast';
import {
  Nothing,
  useGivingHere,
  usePeople,
  type InGiving,
  type People,
} from './place';
import { shareLink } from './share';
import { noRoom, useAsking } from './use-team';

const HOME = '/dashboard/giving';
const BY = [
  { id: 'email', label: 'Email' },
  { id: 'link', label: 'Link for any chat' },
] as const;

/** Asking someone to help run it. They use their own TipMe account. */
export function Invite() {
  const { here, without, retry } = useGivingHere();
  const people = usePeople();
  const leave = useSheetLeave(false, HOME);
  const said = (body: React.ReactNode, middle = false) => (
    <Flow
      onBack={leave}
      leave={{ label: 'Close', icon: 'xmark', onPress: leave }}
      pages={[
        {
          key: 'form',
          title: 'Invite',
          small: true,
          body: <Screen middle={middle}>{body}</Screen>,
        },
      ]}
    />
  );
  const body = () => {
    if (!here && without !== 'loading')
      return without === 'failed'
        ? said(<LoadFailed onRetry={retry} />)
        : said(<Nothing />, true);
    if (here && !here.has('people'))
      return said(
        <Alone icon="lock" title="Only the owner and HQ admins can invite" />,
        true,
      );
    if (here?.organisation.status === 'suspended')
      return said(
        <Alone
          icon="lock"
          title={`You can’t invite people while TipMe has paused ${here.organisation.name}.`}
        />,
        true,
      );
    if (people?.loaded === null)
      return said(<LoadFailed onRetry={async () => people.retry()} />);
    return here && people?.loaded ? (
      <Form
        key={here.organisation.id}
        here={here}
        people={people}
        loaded={people.loaded}
      />
    ) : (
      said(
        <Section>
          <RowBones rows={4} label="Loading" />
        </Section>,
      )
    );
  };
  return <OnSheet value>{body()}</OnSheet>;
}

function Form({
  here: { organisation },
  people,
  loaded,
}: {
  here: InGiving;
  people: People;
  loaded: NonNullable<People['loaded']>;
}) {
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  // The server said so, or what is known of them does; not of the link that has just taken the place.
  const [refused, setRefused] = useState(false);
  const full =
    !link && (refused || noRoom(organisation, loaded.admins, people.open));
  const leave = useSheetLeave(busy, HOME);
  const form = useAsking({
    organisation,
    branches: people.openBranches,
    setBusy,
    onAsked: (asked) => {
      if (asked === 'full') {
        setRefused(true);
        return people.retry();
      }
      buzz.done();
      if (asked.kind === 'link') setLink(asked.link);
      else {
        say('Invitation sent');
        leave();
      }
      people.retry();
    },
  });
  const { role, by, wrong, noBranch } = form;
  const free = organisation.plan === 'free';
  const branch =
    role === 'branch_admin' &&
    (noBranch ? (
      <Section foot={noBranch} bad={wrong.branch !== ''} />
    ) : (
      <Section foot={wrong.branch || undefined} bad>
        <PullRow
          title="Branch"
          value={
            people.openBranches.find((one) => one.id === form.branchId)?.name ??
            'Choose'
          }
          options={people.openBranches.map(({ id, name }) => ({
            label: name,
            on: form.branchId === id,
            onPress: () => form.setBranchId(id),
          }))}
        />
      </Section>
    ));
  const pages: FlowPage[] = [
    {
      key: 'form',
      title: 'Invite',
      small: true,
      held: busy,
      acts: full
        ? undefined
        : [
            {
              label: by === 'link' ? 'Make a link' : 'Send',
              main: true,
              disabled: busy || !online,
              onPress: () => void form.send(),
            },
          ],
      body: full ? (
        <Screen middle>
          <Alone
            icon="person"
            title="Giving Free covers one HQ admin"
            body="Remove them or cancel an invitation first."
          />
        </Screen>
      ) : (
        <Screen testID="giving-invite">
          {wrong.form !== '' && (
            <Notice title="That didn’t send" body={wrong.form} />
          )}
          <ListPick
            name="They’ll be"
            options={people.roles.map((one) => ({
              id: one,
              label: roleLine(one) ?? '',
              small: roleDoes(one),
              disabled: busy,
            }))}
            value={role}
            onChange={form.setRole}
            foot={
              free
                ? 'Giving Pro adds Branch admin, Finance and Viewer.'
                : undefined
            }
          />
          {branch}
          <Section
            foot={
              wrong.email ||
              (by === 'link'
                ? 'Send it in any chat. It works for one person.'
                : undefined)
            }
            bad={wrong.email !== ''}
          >
            {[
              <PullRow
                key="by"
                title="Invite by"
                options={BY.map(({ id, label }) => ({
                  label,
                  on: by === id,
                  onPress: () => form.setBy(id),
                }))}
              />,
              by === 'email' && (
                <ListField
                  key="email"
                  label="Email"
                  placeholder="name@example.com"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="off"
                  autoCorrect={false}
                  spellCheck={false}
                  maxLength={254}
                  value={form.email}
                  editable={!busy}
                  onChangeText={form.setEmail}
                />
              ),
            ].filter(Boolean)}
          </Section>
        </Screen>
      ),
    },
  ];
  if (link)
    pages.push({
      key: 'link',
      title: 'Invite',
      small: true,
      held: true,
      done: leave,
      body: (
        <Screen testID="giving-invite-link">
          <Alone
            top
            icon="camp"
            title="Your link is ready"
            body="It works once, for 7 days. You won’t see it again after you close this, so send it now."
          >
            <Button
              kind="purple"
              label="Share"
              onPress={() =>
                void shareLink(
                  link,
                  `${organisation.name} invites you to help run their giving on TipMe.`,
                )
              }
            />
            <Button
              kind="quiet"
              label="Copy link"
              onPress={() => void copyLink(link)}
            />
          </Alone>
        </Screen>
      ),
    });
  return (
    <Flow
      pages={pages}
      onBack={() => undefined}
      leave={{ label: 'Close', icon: 'xmark', onPress: leave }}
    />
  );
}
