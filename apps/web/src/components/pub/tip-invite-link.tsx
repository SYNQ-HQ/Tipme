'use client';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type { MyTipInvite } from '@tipme/contracts';
import { shortInviteName } from '@tipme/contracts/tip-invite';
import { InputField } from '@tipme/ui';
import { NavIcon } from '@/components/dashboard-poster/nav-icon';
import { leaveEmail } from '@/lib/tip-invites/api';
import { failedWords, linkWords, shownLink } from '@/lib/tip-invites/words';
import { PubButton, PubNote } from './pub-parts';
import {
  CopySaid,
  InviteHeart,
  ShareButton,
  useInviteMessage,
} from './tip-invite-parts';

/**
 * For someone without a page: one email when the person joins. What they typed stays on this page only;
 * the server never sends an address back, so later the card says just that one is coming.
 */
function TellMe({
  invite,
  onLeft,
  onGone,
}: {
  invite: MyTipInvite;
  onLeft: () => void;
  onGone: () => void;
}) {
  const id = useId();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const name = shortInviteName(invite.recipientName);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const typed = email.trim();
    const bad = 'Enter your email, like name@example.com.';
    setFailed('');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typed)) {
      setError(bad);
      document.getElementById(`${id}-email`)?.focus();
      return;
    }
    setBusy(true);
    const result = await leaveEmail(invite.id, typed);
    setBusy(false);
    if (result.ok) onLeft();
    else if (result.status === 404 || result.status === 409) onGone();
    else if (result.code === 'VALIDATION_FAILED') setError(bad);
    else setFailed(failedWords(result));
  };
  return (
    <section className="pub-card">
      {/* One live region for both, so the change is read out. */}
      <div role="status">
        <h2>
          {invite.willEmail
            ? 'We’ll email you'
            : 'Want to know when they join?'}
        </h2>
        {invite.willEmail && (
          <p className="pub-lede">
            Once, {email && <>at {email.trim()}, </>}when {name}’s page is
            ready. Then we delete your email.
          </p>
        )}
      </div>
      {!invite.willEmail && (
        <form
          className="pub-form"
          onSubmit={(event) => void submit(event)}
          noValidate
        >
          <InputField
            id={`${id}-email`}
            label="Your email"
            type="email"
            autoComplete="email"
            placeholder="name@example.com"
            hint="We use it for this one email, then delete it."
            disabled={busy}
            value={email}
            error={error || undefined}
            onChange={(event) => {
              setEmail(event.target.value);
              setError('');
            }}
          />
          {failed && <PubNote tone="bad">{failed}</PubNote>}
          <div className="pub-acts">
            <PubButton type="submit" busy={busy}>
              {busy ? 'Saving' : 'Tell me'}
            </PubButton>
          </div>
        </form>
      )}
    </section>
  );
}

/** The link to send, in a message they can share or copy. TipMe sends nothing to the person. */
export function TipInviteLink({
  invite,
  hasPage,
  onLeft,
  onGone,
  children,
}: {
  invite: MyTipInvite;
  /** Signed in with a page: the bell tells them, so no email is asked for. */
  hasPage: boolean;
  onLeft: () => void;
  /** The invite ended or was used meanwhile. */
  onGone: () => void;
  /** The ways on, under the cards. */
  children: ReactNode;
}) {
  const { words, link, copied, trouble, copy, share } =
    useInviteMessage(invite);
  return (
    <div className="pub-two pub-two--mid">
      <div>
        <InviteHeart />
        <h1 className="pub-big" tabIndex={-1}>
          Now send it to {shortInviteName(invite.recipientName)}
        </h1>
        <p className="pub-big__more">
          {linkWords({
            told: hasPage || invite.willEmail,
            endsAt: invite.endsAt,
          })}
        </p>
      </div>
      <div className="pub-after">
        <section className="pub-card">
          <h2>Your message</h2>
          <p className="pub-inv-message">
            {words}
            <a href={link}>{shownLink(link)}</a>
          </p>
          <div className="pub-acts">
            <ShareButton onShare={share} />
            <PubButton onClick={() => void copy()}>
              <NavIcon name={copied ? 'check' : 'copy'} />
              {copied ? 'Copied' : 'Copy the message'}
            </PubButton>
          </div>
          <CopySaid copied={copied} trouble={trouble} />
        </section>
        {!hasPage && (
          <TellMe
            key={invite.id}
            invite={invite}
            onLeft={onLeft}
            onGone={onGone}
          />
        )}
        <p className="pub-inv-way">{children}</p>
      </div>
    </div>
  );
}
