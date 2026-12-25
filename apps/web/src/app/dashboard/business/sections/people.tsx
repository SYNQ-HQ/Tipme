'use client';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type {
  BusinessDetail,
  InvitationRow,
  MemberRow,
} from '@tipme/contracts';
import { Button, InputField, StateLine } from '@tipme/ui';
import { CodeField } from '@/components/account/code-field';
import { AvatarImage } from '@/components/avatar';
import { LimitMoment } from '@/components/business/limit-moment';
import { hasAvatar } from '@/lib/avatar-source';
import {
  loadInvitations,
  loadMembers,
  removeMember,
  revokeInvitation,
} from '@/lib/business/members-api';
import {
  OWNER_CAN,
  OWNER_CANCELLED,
  OWNER_CODE_FIRST,
  ownerCodeSentWords,
} from '@/lib/business/owner-code-words';
import { useBusinessLive } from '@/lib/business/use-business-live';
import { useInvite, type InviteAs } from './use-invite';

// Business PR B3: the Business page's People section: the team per location, Remove, the open
// invitations with Revoke, and Invite by email, one-time link or TipMe username. A business never
// creates an account: whoever accepts uses their own.

const AS_WORDS: Record<InviteAs, string> = {
  staff: 'Team member',
  location_manager: 'Location manager',
  owner: 'Owner',
};
const dateOf = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Africa/Lagos',
  }).format(new Date(iso));

/** A one-time link, shown once: copy it, or share it on WhatsApp from the manager's own phone. */
function OneTimeLink({
  link,
  businessName,
  onDone,
}: {
  link: string;
  businessName: string;
  onDone: () => void;
}) {
  const id = useId();
  const [copied, setCopied] = useState<boolean | null>(null);
  const url = new URL(link, window.location.origin).toString();
  const message = `${businessName} invites you to receive tips there on TipMe. Open this link to join: ${url}`;
  return (
    <div
      className="business-people__link"
      aria-labelledby={`${id}-title`}
      role="group"
    >
      <p id={`${id}-title`} className="business-people__link-title">
        Your invitation link
      </p>
      <InputField id={`${id}-url`} label="Link" value={url} readOnly />
      <p className="tm-hint">
        This link works once, for 7 days. Anyone who opens it can join, so send
        it only to them.
      </p>
      <div className="business-people__actions">
        <Button
          onClick={() =>
            void navigator.clipboard
              ?.writeText(url)
              .then(() => setCopied(true))
              .catch(() => setCopied(false))
          }
        >
          Copy link
        </Button>
        <a
          className="tm-button tm-button--secondary"
          data-material="raised"
          href={`https://wa.me/?text=${encodeURIComponent(message)}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          Share on WhatsApp
        </a>
        <Button variant="quiet" onClick={onDone}>
          Done
        </Button>
      </div>
      {copied === true && <StateLine tone="status">Copied.</StateLine>}
      {copied === false && (
        <StateLine tone="error">
          We couldn’t copy it. Select the link and copy it yourself.
        </StateLine>
      )}
    </div>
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
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  return (
    <form
      className="business-people__invite"
      onSubmit={(event) => void form.confirm(event)}
      noValidate
    >
      <p>
        {ownerCodeSentWords(to, who)} {OWNER_CAN}
      </p>
      <CodeField
        ref={input}
        id={`${id}-code`}
        label="6-digit code"
        value={form.code}
        onChange={form.setCode}
        error={form.codeProblem || undefined}
      />
      <div className="business-people__actions">
        <Button type="submit" disabled={form.busy}>
          {who === null ? 'Make the link' : 'Invite as an owner'}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={form.busy}
          onClick={() => void form.newCode()}
        >
          New code
        </Button>
        <Button
          type="button"
          variant="quiet"
          disabled={form.busy}
          onClick={form.back}
        >
          Back
        </Button>
      </div>
      <p className="tm-hint" role="status">
        {form.codeSaid}
      </p>
    </form>
  );
}

function InviteForm({
  business,
  changes,
  start,
  onInvited,
}: {
  business: BusinessDetail;
  /** Goes up when someone was removed, or an invitation withdrawn, on this page. */
  changes: number;
  /** A cancelled owner's invitation to send again. */
  start?: InvitationRow;
  onInvited: () => void;
}) {
  const id = useId();
  const form = useInvite(business, onInvited, start);
  const { owner, open, as, kept, locationId, channel, email, limit } = form;
  const { query, found, chosen, busy, error, sent, link, submit } = form;

  if (link)
    return (
      <OneTimeLink
        link={link}
        businessName={business.name}
        onDone={form.clearLink}
      />
    );
  if (form.approve)
    return (
      <OwnerCode form={form} to={form.approve.to} who={form.approve.who} />
    );
  if (limit && business.usage?.plan === limit.plan && business.usage)
    return (
      <LimitMoment
        kind="staff"
        business={business}
        usage={business.usage}
        keptEmail={limit.keptEmail}
        changes={changes}
        onDismiss={form.clearLimit}
        returnTo={`${id}-send`}
      />
    );
  return (
    <form className="business-people__invite" onSubmit={submit} noValidate>
      {owner && (
        <fieldset className="business-people__choice">
          <legend>Invite them as</legend>
          {(['staff', 'location_manager', 'owner'] as const).map((value) => (
            <label key={value} className="tip-remember">
              <input
                type="radio"
                name={`${id}-as`}
                value={value}
                checked={as === value}
                onChange={() => form.setAs(value)}
              />
              <span>{AS_WORDS[value]}</span>
            </label>
          ))}
        </fieldset>
      )}
      {as === 'owner' && (
        <p className="tm-hint">
          {OWNER_CAN} {OWNER_CODE_FIRST}
        </p>
      )}
      {as !== 'owner' && (
        <div className="tm-field">
          <label htmlFor={`${id}-location`}>Location</label>
          <select
            id={`${id}-location`}
            className="tm-input"
            value={locationId}
            disabled={!owner}
            onChange={(event) => form.setLocationId(event.target.value)}
          >
            {open.map((location) => (
              <option key={location.id} value={location.id}>
                {location.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <fieldset className="business-people__choice">
        <legend>How should we reach them?</legend>
        {(
          [
            ['email', 'Email'],
            ['link', 'Link'],
            ['user', 'TipMe username'],
          ] as const
        ).map(([value, words]) => (
          <label key={value} className="tip-remember">
            <input
              type="radio"
              name={`${id}-channel`}
              value={value}
              checked={channel === value}
              onChange={() => form.setChannel(value)}
            />
            <span>{words}</span>
          </label>
        ))}
      </fieldset>
      {channel === 'email' && (
        <InputField
          id={`${id}-email`}
          label="Their email address"
          type="email"
          autoComplete="off"
          value={email}
          error={error?.field === 'email' ? error.words : undefined}
          onChange={(event) => form.setEmail(event.target.value)}
        />
      )}
      {channel === 'email' && kept && email === kept.email && (
        <p className="tm-hint">
          We’ve kept {kept.email}. You can send the invitation now.
        </p>
      )}
      {channel === 'link' && (
        <p className="tm-hint">
          You’ll get a link to send them yourself, by WhatsApp or a message.
        </p>
      )}
      {channel === 'user' && (
        <div className="business-people__search">
          <InputField
            id={`${id}-user`}
            label="Their TipMe username"
            hint="Only live TipMe pages show. We never show anyone’s phone or email."
            autoComplete="off"
            value={query}
            error={error?.field === 'user' ? error.words : undefined}
            onChange={(event) => form.setQuery(event.target.value)}
          />
          {found && found.length === 0 && (
            <StateLine tone="status">
              No live TipMe page has that username.
            </StateLine>
          )}
          {found && found.length > 0 && (
            <ul
              className="business-people__found"
              aria-label="TipMe pages found"
            >
              {found.map((card) => (
                <li key={card.handle}>
                  <button
                    type="button"
                    className="business-people__card"
                    aria-pressed={chosen === card.handle}
                    onClick={() => form.setChosen(card.handle)}
                  >
                    <span className="business-people__photo" aria-hidden="true">
                      {hasAvatar(card.avatarPath) ? (
                        <AvatarImage
                          src={card.avatarPath}
                          name={card.displayName}
                          width={40}
                          height={40}
                          sizes="40px"
                        />
                      ) : (
                        <span className="avatar--initials">
                          {Array.from(card.displayName)[0]?.toUpperCase()}
                        </span>
                      )}
                    </span>
                    <span>
                      <strong>{card.displayName}</strong>
                      <span className="tm-hint">@{card.handle}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="business-people__actions">
        <Button id={`${id}-send`} type="submit" disabled={busy}>
          {as === 'owner'
            ? 'Email me a code'
            : channel === 'link'
              ? 'Make a link'
              : 'Send invitation'}
        </Button>
      </div>
      {error && !error.field && (
        <StateLine tone="error">{error.words}</StateLine>
      )}
      {sent && (
        <StateLine tone="status">
          {sent.startsWith('@')
            ? `Invitation sent to ${sent}. They’ll see it on their Work page.`
            : `Invitation sent to ${sent}.`}
        </StateLine>
      )}
    </form>
  );
}

function invitationWho(row: InvitationRow): string {
  if (row.target === 'email') return row.email ?? 'Email';
  if (row.target === 'user')
    return row.handle ? `@${row.handle}` : 'A TipMe page';
  return 'One-time link';
}

/** The People section's card, drawn per business by the Business page. */
export function PeopleCard({ business }: { business: BusinessDetail }) {
  const [members, setMembers] = useState<MemberRow[] | null | undefined>(
    undefined,
  );
  const [changes, setChanges] = useState(0);
  const [invitations, setInvitations] = useState<InvitationRow[] | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [again, setAgain] = useState<InvitationRow>();
  const inviteHeading = useRef<HTMLHeadingElement>(null);
  const [said, setSaid] = useState<{
    tone: 'status' | 'error';
    words: string;
  } | null>(null);

  const reload = useCallback(() => {
    void loadMembers(business.id).then((result) =>
      setMembers(result.ok ? result.data : null),
    );
    void loadInvitations(business.id).then((result) =>
      setInvitations(result.ok ? result.data : null),
    );
  }, [business.id]);
  useEffect(reload, [reload]);
  useBusinessLive(reload);

  const locationName = (locationId?: string) =>
    business.locations.find((location) => location.id === locationId)?.name ??
    '';
  const open = (invitations ?? []).filter((row) => row.state === 'open');
  const cancelled = (invitations ?? []).filter((row) => row.needsCode);

  const remove = async (member: MemberRow) => {
    const result = await removeMember(business.id, member.memberId);
    setConfirm(null);
    setSaid(
      result.ok || result.status === 404
        ? {
            tone: 'status',
            words: `${member.shownName} is no longer on the team.`,
          }
        : {
            tone: 'error',
            words: 'We couldn’t do that just now. Please try again.',
          },
    );
    setChanges((n) => n + 1);
    reload();
  };
  const revoke = async (row: InvitationRow) => {
    const result = await revokeInvitation(business.id, row.id);
    setSaid(
      result.ok
        ? { tone: 'status', words: 'Invitation withdrawn.' }
        : { tone: 'error', words: 'That invitation was already answered.' },
    );
    setChanges((n) => n + 1);
    reload();
  };

  return (
    <div className="business-people">
      {said && <StateLine tone={said.tone}>{said.words}</StateLine>}
      <h3>Team</h3>
      {members === undefined ? (
        <p className="tm-hint">Loading the team…</p>
      ) : members === null ? (
        <StateLine tone="error">We couldn’t load the team just now.</StateLine>
      ) : members.length === 0 ? (
        <p className="tm-hint">
          Nobody has joined yet. Invite your team below.
        </p>
      ) : (
        <ul className="business-people__list">
          {members.map((member) => (
            <li key={member.memberId}>
              <span className="business-people__who">
                <strong>{member.shownName}</strong>
                <span className="tm-hint">
                  @{member.profileHandle} · {locationName(member.locationId)}
                  {member.onShift ? ' · On shift' : ''}
                </span>
              </span>
              {confirm === member.memberId ? (
                <span
                  className="business-people__actions"
                  role="group"
                  aria-label={`Remove ${member.shownName}?`}
                >
                  <span>
                    They stop showing straight away. Their tips stay theirs.
                  </span>
                  <Button onClick={() => void remove(member)}>
                    Yes, remove {member.shownName}
                  </Button>
                  <Button variant="secondary" onClick={() => setConfirm(null)}>
                    Keep
                  </Button>
                </span>
              ) : (
                <Button
                  variant="quiet"
                  onClick={() => setConfirm(member.memberId)}
                >
                  Remove {member.shownName}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {open.length > 0 && (
        <>
          <h3>Waiting to answer</h3>
          <ul className="business-people__list">
            {open.map((row) => (
              <li key={row.id}>
                <span className="business-people__who">
                  <strong>{invitationWho(row)}</strong>
                  <span className="tm-hint">
                    {row.kind === 'staff'
                      ? 'Team member'
                      : AS_WORDS[row.role ?? 'owner']}
                    {row.locationId ? ` · ${locationName(row.locationId)}` : ''}{' '}
                    · until {dateOf(row.expiresAt)}
                  </span>
                </span>
                <Button variant="quiet" onClick={() => void revoke(row)}>
                  Withdraw invitation for {invitationWho(row)}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      {cancelled.length > 0 && (
        <>
          <h3>Owners to invite again</h3>
          <p className="tm-hint">{OWNER_CANCELLED}</p>
          <ul className="business-people__list">
            {cancelled.map((row) => (
              <li key={row.id}>
                <span className="business-people__who">
                  <strong>{invitationWho(row)}</strong>
                  <span className="tm-hint">Owner · cancelled</span>
                </span>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setAgain(row);
                    inviteHeading.current?.focus();
                  }}
                >
                  Send again to {invitationWho(row)}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3 ref={inviteHeading} tabIndex={-1}>
        Invite someone
      </h3>
      <p className="tm-hint">
        They join with their own TipMe account, and their tips go to their own
        balance.
      </p>
      <InviteForm
        key={again?.id}
        business={business}
        changes={changes}
        start={again}
        onInvited={reload}
      />
    </div>
  );
}
