import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import type { BusinessDetail, InvitationRow } from '@tipme/contracts';
import {
  useInvite,
  type InviteAs,
  type InviteChannel,
} from '@/app/dashboard/business/sections/use-invite';
import {
  OWNER_CAN,
  OWNER_CODE_FIRST,
  ownerCodeSentWords,
} from '@/lib/business/owner-code-words';
import { PRESSED } from '~/account/form';
import { shareLink } from '~/giving/share';
import { WEB_ORIGIN } from '~/native/config';
import { Field, type InputHandle } from '~/ui/field';
import { Chips, Choices, Problem, Slip } from '~/ui/parts';
import { copyLink } from '~/ui/toast';
import { DigitsField } from '~/withdraw/digits-field';
import { Quiet, useReadOut } from '~/withdraw/parts';
import { Button } from '~/ui/press';
import { Legend, PlanFull } from './parts';
import { SheetActs, Step } from './sheets';

const AS: readonly { id: InviteAs; label: string }[] = [
  { id: 'staff', label: 'Team member' },
  { id: 'location_manager', label: 'Manager' },
  { id: 'owner', label: 'Owner' },
];
const BY: readonly { id: InviteChannel; label: string }[] = [
  { id: 'email', label: 'Email' },
  { id: 'link', label: 'Link' },
  { id: 'user', label: 'TipMe name' },
];

type Form = ReturnType<typeof useInvite>;

/** The code emailed to the owner who invites, before another owner's invitation goes. */
function OwnerCode({
  form,
  to,
  who,
}: {
  form: Form;
  to: string;
  who: string | null;
}) {
  const input = useRef<InputHandle>(null);
  useEffect(() => input.current?.focus(), []);
  useReadOut(form.codeSaid);
  const confirm = () => void form.confirm(PRESSED);
  return (
    <>
      <Quiet>{`${ownerCodeSentWords(to, who)} ${OWNER_CAN}`}</Quiet>
      <DigitsField
        ref={input}
        label="6-digit code"
        length={6}
        value={form.code}
        onChange={form.setCode}
        onSubmit={confirm}
        problem={form.codeProblem}
      />
      <SheetActs
        main={who === null ? 'Make the link' : 'Invite as an owner'}
        other="New code"
        busy={form.busy}
        onMain={confirm}
        onOther={() => void form.newCode()}
      />
      <Button
        full
        kind="quiet"
        label="Back"
        disabled={form.busy}
        onPress={form.back}
        style={{ marginTop: 8 }}
      />
      {form.codeSaid !== '' && <Quiet small>{form.codeSaid}</Quiet>}
    </>
  );
}

/** Asking someone to join. They use their own TipMe account: a business never makes one. */
export function InviteStep({
  business,
  start,
  onClose,
  onInvited,
}: {
  business: BusinessDetail;
  /** A cancelled owner's invitation to send again. */
  start?: InvitationRow;
  onClose: () => void;
  onInvited: () => void;
}) {
  const form = useInvite(business, onInvited, start);
  const { as, channel, error, found, link, sent, limit } = form;
  const { usage } = business;
  if (link) {
    const url = new URL(link, WEB_ORIGIN).toString();
    return (
      <Step title="Your link is ready">
        <Quiet>It works once, for 7 days. Send it to one person.</Quiet>
        <View style={{ marginTop: 12 }}>
          <Slip title={url.replace(/^https?:\/\//, '')} />
        </View>
        <SheetActs
          main="Share"
          other="Copy link"
          onMain={() =>
            void shareLink(
              url,
              `${business.name} invites you to join them on TipMe.`,
            )
          }
          onOther={() => void copyLink(url)}
        />
      </Step>
    );
  }
  if (sent)
    return (
      <Step title="Invitation sent">
        <Quiet>{`${sent} has 7 days to answer.`}</Quiet>
        <SheetActs
          main="Invite someone else"
          other="Done"
          onMain={form.clearSent}
          onOther={onClose}
        />
      </Step>
    );
  if (form.approve)
    return (
      <Step title="Check your email" busy={form.busy}>
        <OwnerCode form={form} to={form.approve.to} who={form.approve.who} />
      </Step>
    );
  if (
    as === 'staff' &&
    usage &&
    (limit?.plan === usage.plan || usage.staff.used >= usage.staff.limit)
  )
    return (
      <PlanFull
        kind="staff"
        business={business}
        keptEmail={limit?.keptEmail}
        onClose={onClose}
        onInviteManager={() => form.setAs('location_manager')}
      />
    );
  const submit = () => {
    if (!form.busy) void form.submit(PRESSED);
  };
  return (
    <Step title="Invite someone" busy={form.busy}>
      {form.owner && (
        <>
          <Legend>They’ll be</Legend>
          <Chips
            label="They’ll be"
            on="sheet"
            options={AS}
            value={as}
            onChange={form.setAs}
          />
        </>
      )}
      {as === 'owner' && (
        <Quiet small>{`${OWNER_CAN} ${OWNER_CODE_FIRST}`}</Quiet>
      )}
      {as !== 'owner' && form.owner && form.open.length > 1 && (
        <>
          <Legend>Where</Legend>
          <Choices
            label="Where"
            options={form.open.map(({ id, name }) => ({ id, label: name }))}
            value={form.locationId}
            onChange={form.setLocationId}
          />
        </>
      )}
      <Legend>Invite them by</Legend>
      <Chips
        label="Invite them by"
        on="sheet"
        options={BY}
        value={channel}
        onChange={form.setChannel}
      />
      {channel === 'email' && (
        <Field
          label="Their email"
          keyboardType="email-address"
          inputMode="email"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect={false}
          value={form.email}
          editable={!form.busy}
          problem={error?.field === 'email' ? error.words : undefined}
          onChangeText={form.setEmail}
          onSubmitEditing={submit}
        />
      )}
      {channel === 'link' && (
        <Quiet small>Send it in any chat. It works for one person.</Quiet>
      )}
      {channel === 'user' && (
        <>
          <Field
            label="Username"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect={false}
            value={form.query}
            editable={!form.busy}
            problem={error?.field === 'user' ? error.words : undefined}
            onChangeText={form.setQuery}
          />
          {found?.length === 0 && (
            <View accessibilityLiveRegion="polite">
              <Quiet small>No live TipMe page has that username.</Quiet>
            </View>
          )}
          {found && found.length > 0 && (
            <View style={{ marginTop: 8 }}>
              <Choices
                label="TipMe pages found"
                options={found.map((card) => ({
                  id: card.handle,
                  label: `${card.displayName}, @${card.handle}`,
                }))}
                value={form.chosen}
                onChange={form.setChosen}
              />
            </View>
          )}
        </>
      )}
      <Problem>{error && !error.field ? error.words : ''}</Problem>
      <SheetActs
        main={
          as === 'owner'
            ? 'Email me a code'
            : channel === 'link'
              ? 'Make a link'
              : 'Send invitation'
        }
        busy={form.busy}
        onMain={submit}
      />
    </Step>
  );
}
