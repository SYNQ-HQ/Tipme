'use client';
import { useEffect, useId, useRef } from 'react';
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
import { PlanFull } from './business-parts';
import { Field, Main, Problem, Quiet, SetSheet } from './settings-parts';
import { copyLink } from './toast';
import { DigitsField } from './withdraw-pin';

const AS: [InviteAs, string][] = [
  ['staff', 'Team member'],
  ['location_manager', 'Manager'],
  ['owner', 'Owner'],
];
const BY: [InviteChannel, string][] = [
  ['email', 'Email'],
  ['link', 'Link'],
  ['user', 'TipMe name'],
];

function Pick<T extends string>({
  name,
  options,
  value,
  onChange,
}: {
  name: string;
  options: [T, string][];
  value: T;
  onChange: (value: T) => void;
}) {
  const id = useId();
  return (
    <>
      <p id={id} className="dr-field">
        {name}
      </p>
      <div className="dr-seg" role="group" aria-labelledby={id}>
        {options.map(([option, words]) => (
          <button
            key={option}
            type="button"
            aria-pressed={value === option}
            onClick={() => onChange(option)}
          >
            {words}
          </button>
        ))}
      </div>
    </>
  );
}

/** The code emailed to the owner who invites, before another owner's invitation goes. */
function OwnerCode({
  form,
  to,
  who,
}: {
  form: ReturnType<typeof useInvite>;
  to: string;
  who: string | null;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  return (
    <>
      <p className="dr-soft">
        {ownerCodeSentWords(to, who)} {OWNER_CAN}
      </p>
      <form noValidate onSubmit={(event) => void form.confirm(event)}>
        <DigitsField
          label="6-digit code"
          length={6}
          value={form.code}
          onChange={form.setCode}
          problem={form.codeProblem}
          inputRef={input}
        />
        <Main busy={form.busy}>
          {who === null ? 'Make the link' : 'Invite as an owner'}
        </Main>
      </form>
      <Quiet onClick={() => void form.newCode()}>New code</Quiet>
      <Quiet onClick={form.back}>Back</Quiet>
      <p className="dr-fine" role="status">
        {form.codeSaid}
      </p>
    </>
  );
}

/** Asking someone to join. They use their own TipMe account: a business never makes one. */
export function InviteSheet({
  business,
  start,
  say,
  onClose,
  onInvited,
}: {
  business: BusinessDetail;
  /** A cancelled owner's invitation to send again. */
  start?: InvitationRow;
  say: (words: string) => void;
  onClose: () => void;
  onInvited: () => void;
}) {
  const id = useId();
  const form = useInvite(business, onInvited, start);
  const { as, channel, error, found, link, sent, limit } = form;
  const { usage } = business;
  if (link) {
    const url = new URL(link, window.location.origin).toString();
    const share = async () => {
      if (!navigator.share) return void copyLink(url, say);
      try {
        await navigator.share({
          text: `${business.name} invites you to join them on TipMe.`,
          url,
        });
      } catch {
        // Closed the share sheet.
      }
    };
    return (
      <SetSheet title="Your link is ready" onClose={onClose}>
        <p className="dr-soft">
          It works once, for 7 days. Send it to one person.
        </p>
        <p className="dr-biz__url">{url.replace(/^https?:\/\//, '')}</p>
        <Main type="button" onClick={() => void share()}>
          Share
        </Main>
        <Quiet onClick={() => void copyLink(url, say)}>Copy link</Quiet>
      </SetSheet>
    );
  }
  if (sent)
    return (
      <SetSheet title="Invitation sent" onClose={onClose}>
        <p className="dr-soft" role="status">
          {sent} has 7 days to answer.
        </p>
        <Main type="button" onClick={form.clearSent}>
          Invite someone else
        </Main>
        <Quiet onClick={onClose}>Done</Quiet>
      </SetSheet>
    );
  if (form.approve)
    return (
      <SetSheet title="Check your email" busy={form.busy} onClose={onClose}>
        <OwnerCode form={form} to={form.approve.to} who={form.approve.who} />
      </SetSheet>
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
  return (
    <SetSheet title="Invite someone" busy={form.busy} onClose={onClose}>
      <form noValidate onSubmit={(event) => void form.submit(event)}>
        {form.owner && (
          <Pick
            name="They’ll be"
            options={AS}
            value={as}
            onChange={form.setAs}
          />
        )}
        {as === 'owner' && (
          <p className="dr-hint">
            {OWNER_CAN} {OWNER_CODE_FIRST}
          </p>
        )}
        {as !== 'owner' && form.owner && form.open.length > 1 && (
          <>
            <label className="dr-field" htmlFor={`${id}-where`}>
              Where
            </label>
            <select
              id={`${id}-where`}
              className="dr-input"
              value={form.locationId}
              onChange={(event) => form.setLocationId(event.target.value)}
            >
              {form.open.map((place) => (
                <option key={place.id} value={place.id}>
                  {place.name}
                </option>
              ))}
            </select>
          </>
        )}
        <Pick
          name="Invite them by"
          options={BY}
          value={channel}
          onChange={form.setChannel}
        />
        {channel === 'email' && (
          <Field
            label="Their email"
            type="email"
            autoComplete="off"
            value={form.email}
            error={error?.field === 'email' ? error.words : ''}
            onChange={(event) => form.setEmail(event.target.value)}
          />
        )}
        {channel === 'link' && (
          <p className="dr-hint">
            Send it in any chat. It works for one person.
          </p>
        )}
        {channel === 'user' && (
          <>
            <Field
              label="Username"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              value={form.query}
              error={error?.field === 'user' ? error.words : ''}
              onChange={(event) => form.setQuery(event.target.value)}
            />
            <div role="status">
              {found?.length === 0 && (
                <p className="dr-hint">No live TipMe page has that username.</p>
              )}
            </div>
            {found && found.length > 0 && (
              <fieldset className="dr-choices">
                <legend className="sr-only">TipMe pages found</legend>
                {found.map((card) => (
                  <label key={card.handle}>
                    <input
                      type="radio"
                      name={`${id}-who`}
                      checked={form.chosen === card.handle}
                      onChange={() => form.setChosen(card.handle)}
                    />
                    <span>
                      {card.displayName}, @{card.handle}
                    </span>
                  </label>
                ))}
              </fieldset>
            )}
          </>
        )}
        <Problem text={error && !error.field ? error.words : ''} />
        <Main busy={form.busy}>
          {as === 'owner'
            ? 'Email me a code'
            : channel === 'link'
              ? 'Make a link'
              : 'Send invitation'}
        </Main>
      </form>
    </SetSheet>
  );
}
