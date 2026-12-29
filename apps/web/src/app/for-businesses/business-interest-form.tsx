'use client';

import Link from 'next/link';
import { ActionLink, Button, Surface } from '@tipme/ui';
import { businessContact, useInterestDraft } from './use-interest-draft';

/** Today's interest card (use-interest-draft.ts holds what it does). */
export function BusinessInterestForm() {
  const { email, setEmail, draftUrl, clear, prepareEmail } = useInterestDraft();

  return (
    <Surface material="instrument" className="business-card">
      {draftUrl ? (
        <div
          className="business-card__done"
          role="status"
          data-testid="interest-done"
        >
          <p className="business-card__big">Your email is ready to send.</p>
          <p>
            Sending it is what registers your interest: open the draft to{' '}
            {businessContact} and press Send. Once it arrives, we’ll write to
            you when TipMe for businesses is ready.
          </p>
          <ActionLink variant="continue" href={draftUrl}>
            Open email app
          </ActionLink>
          <Button type="button" variant="secondary" onClick={clear}>
            Use a different email
          </Button>
        </div>
      ) : (
        <form
          className="business-card__form"
          aria-label="Register interest"
          onSubmit={prepareEmail}
        >
          <label
            className="business-card__label"
            htmlFor="business-interest-email"
          >
            Work email
          </label>
          <input
            id="business-interest-email"
            className="tm-well business-card__input"
            type="email"
            autoComplete="email"
            placeholder="you@yourbusiness.com"
            maxLength={254}
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Button type="submit" variant="continue">
            Tell me when it&apos;s ready
          </Button>
        </form>
      )}
      <p className="business-card__note">
        If you send it, we’ll use your email only to tell you about TipMe for
        businesses. Working for yourself?{' '}
        <Link href="/sign-up">You can start today</Link>.
      </p>
    </Surface>
  );
}
