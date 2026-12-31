import { useLocalSearchParams } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { InvitationRow } from '@tipme/contracts';
import {
  useInvite,
  type InviteAs,
  type InviteChannel,
} from '@/app/dashboard/business/sections/use-invite';
import { CodeBoxes } from '~/account/code-boxes';
import { PRESSED } from '~/account/form';
import { UnderCode } from '~/account/pieces';
import { shareLink } from '~/giving/share';
import { WEB_ORIGIN } from '~/native/config';
import { Flow, type FlowPage } from '~/shell/flow';
import { useSheetLeave } from '~/shell/sheet-leave';
import { ListField, ListPick, Section, ValueRow } from '~/ui/list';
import { Alone, Chips, LoadFailed, RowBones } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { PullRow } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { OnSheet, useTheme } from '~/ui/theme';
import { copyLink, say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Lead } from '~/withdraw/page';
import { Nothing, useBusinessHere, type InBusiness } from './place';
import { NoRoom } from './room';

const HOME = '/dashboard/business';
const AS: readonly { id: InviteAs; label: string }[] = [
  { id: 'staff', label: 'Team member' },
  { id: 'location_manager', label: 'Manager' },
  { id: 'owner', label: 'Owner' },
];
const BY: readonly { id: InviteChannel; label: string }[] = [
  { id: 'email', label: 'Email' },
  { id: 'user', label: 'TipMe username' },
  { id: 'link', label: 'Link for any chat' },
];
const TYPED = {
  autoCapitalize: 'none',
  autoComplete: 'off',
  autoCorrect: false,
  spellCheck: false,
} as const;

/**
 * Asking someone to join: `?as=owner` for another owner, `?again=` for a cancelled invitation sent again. They
 * use their own TipMe account; a business never makes one.
 */
export function Invite() {
  const { as, again } = useLocalSearchParams<{ as?: string; again?: string }>();
  const { here, without, retry } = useBusinessHere();
  const leave = useSheetLeave(false, HOME);
  // The one sent again is filled in from the list, so that is read first.
  const known = here && (!again || here.invitations.rows !== undefined);
  return (
    <OnSheet value>
      {known ? (
        <Form
          key={here.business.id}
          here={here}
          as={as}
          start={here.invitations.cancelled.find((row) => row.id === again)}
        />
      ) : (
        <Flow
          onBack={leave}
          leave={{ label: 'Close', icon: 'xmark', onPress: leave }}
          pages={[
            {
              key: 'form',
              title: 'Invite',
              small: true,
              body: (
                <Screen
                  middle={!here && !['loading', 'failed'].includes(without)}
                >
                  {here || without === 'loading' ? (
                    <Section>
                      <RowBones rows={3} label="Loading your business" />
                    </Section>
                  ) : without === 'failed' ? (
                    <LoadFailed onRetry={retry} />
                  ) : (
                    <Nothing />
                  )}
                </Screen>
              ),
            },
          ]}
        />
      )}
    </OnSheet>
  );
}

function Form({
  here: { business, reloadTeam, placeName },
  as: asked,
  start,
}: {
  here: InBusiness;
  as?: string;
  start?: InvitationRow;
}) {
  const t = useTheme();
  const form = useInvite(business, reloadTeam, start);
  const { as, channel, error, found, link, sent, limit, approve, code, busy } =
    form;
  const leave = useSheetLeave(busy, HOME);
  // The address asked for an owner's.
  const [fromLink, setFromLink] = useState(asked === 'owner' && form.owner);
  if (fromLink) {
    setFromLink(false);
    form.setAs('owner');
  }
  const gone = useEffectEvent(() => {
    buzz.done();
    say('Invitation sent');
    leave();
  });
  useEffect(() => {
    if (sent) gone();
  }, [sent]);
  // The code's last digit sends it.
  const full = useEffectEvent(() => void form.confirm(PRESSED));
  useEffect(() => {
    if (code.length === 6) full();
  }, [code]);

  const { usage } = business;
  const noRoom =
    as === 'staff' &&
    usage !== undefined &&
    (limit?.plan === usage.plan || usage.staff.used >= usage.staff.limit);
  const { open } = form;
  const place =
    as === 'owner' ? null : form.owner && open.length > 1 ? (
      <PullRow
        title="Place"
        options={open.map(({ id, name }) => ({
          label: name,
          on: form.locationId === id,
          onPress: () => form.setLocationId(id),
        }))}
      />
    ) : (
      <ValueRow label="Place">{placeName(form.locationId)}</ValueRow>
    );
  const none = channel === 'user' && found?.length === 0;
  const pages: FlowPage[] = [
    {
      key: 'form',
      title: 'Invite',
      small: true,
      held: busy && !approve,
      acts: noRoom
        ? undefined
        : [
            {
              label:
                as === 'owner'
                  ? 'Email me a code'
                  : channel === 'link'
                    ? 'Make a link'
                    : 'Send',
              main: true,
              disabled: busy,
              onPress: () => void form.submit(PRESSED),
            },
          ],
      body: noRoom ? (
        <NoRoom
          kind="staff"
          business={business}
          keptEmail={limit?.keptEmail}
          onManager={
            form.owner ? () => form.setAs('location_manager') : undefined
          }
        />
      ) : (
        <Screen testID="business-invite">
          {form.owner && (
            <View style={styles.as}>
              <Chips
                fill
                label="They’ll be"
                options={AS}
                value={as}
                onChange={form.setAs}
              />
              {as === 'owner' && (
                <Txt kind="tiny" color={t.cardQuiet} style={styles.owner}>
                  An owner can change the bank and withdraw. We’ll email you a
                  code first.
                </Txt>
              )}
            </View>
          )}
          {place && <Section>{place}</Section>}
          <Section
            foot={
              error?.words ??
              (none
                ? 'No live TipMe page has that username.'
                : channel === 'link'
                  ? 'Send it in any chat. It works for one person.'
                  : undefined)
            }
            bad={Boolean(error)}
          >
            {[
              <PullRow
                key="by"
                title="Invite by"
                options={BY.map(({ id, label }) => ({
                  label,
                  on: channel === id,
                  onPress: () => form.setChannel(id),
                }))}
              />,
              channel === 'email' && (
                <ListField
                  key="email"
                  {...TYPED}
                  label="Email"
                  placeholder="name@example.com"
                  keyboardType="email-address"
                  value={form.email}
                  editable={!busy}
                  onChangeText={form.setEmail}
                />
              ),
              channel === 'user' && (
                <ListField
                  key="user"
                  {...TYPED}
                  label="Username"
                  placeholder="@username"
                  value={form.query}
                  editable={!busy}
                  onChangeText={form.setQuery}
                />
              ),
            ].filter(Boolean)}
          </Section>
          {channel === 'user' && found && found.length > 0 && (
            <ListPick
              name="TipMe pages found"
              options={found.map((card) => ({
                id: card.handle,
                label: card.displayName,
                small: `@${card.handle}`,
                disabled: busy,
              }))}
              value={form.chosen}
              onChange={form.setChosen}
            />
          )}
        </Screen>
      ),
    },
  ];
  if (approve)
    pages.push({
      key: 'code',
      title: 'Check your email',
      small: true,
      held: busy,
      body: (
        <Screen>
          <Lead>Enter the code to invite an owner.</Lead>
          <CodeBoxes value={code} busy={busy} onChange={form.setCode} />
          <UnderCode
            problem={form.codeProblem}
            busy={busy}
            onAgain={() => void form.newCode()}
          />
        </Screen>
      ),
    });
  if (link) {
    const url = new URL(link, WEB_ORIGIN).toString();
    pages.push({
      key: 'link',
      title: 'Invite',
      small: true,
      held: true,
      done: leave,
      body: (
        <Screen testID="business-invite-link">
          <Alone
            top
            icon="camp"
            title="Your link is ready"
            body="It works once, for 7 days. Send it to one person."
          >
            <Button
              kind="purple"
              label="Share"
              onPress={() =>
                void shareLink(
                  url,
                  `${business.name} invites you to join them on TipMe.`,
                )
              }
            />
            <Button
              kind="quiet"
              label="Copy link"
              onPress={() => void copyLink(url)}
            />
          </Alone>
        </Screen>
      ),
    });
  }
  return (
    <Flow
      pages={pages}
      onBack={form.back}
      leave={{ label: 'Close', icon: 'xmark', onPress: leave }}
    />
  );
}

const styles = StyleSheet.create({
  as: { gap: 10, marginBottom: 6 },
  owner: { marginHorizontal: 16 },
});
