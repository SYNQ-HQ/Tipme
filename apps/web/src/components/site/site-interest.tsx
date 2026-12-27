'use client';
import Link from 'next/link';
import {
  businessContact,
  useInterestDraft,
} from '@/app/for-businesses/use-interest-draft';

/** The interest form: it writes the visitor's own email, and TipMe stores nothing here. */
export function SiteInterest() {
  const { email, setEmail, draftUrl, clear, prepareEmail } = useInterestDraft();
  return (
    <div className="st-card rs">
      {draftUrl ? (
        <div role="status" data-testid="interest-done">
          <p className="st-card__big">Your email is ready to send.</p>
          <p>
            Sending it is what registers your interest: open the draft to{' '}
            {businessContact} and press Send. Once it arrives, we’ll write to
            you when TipMe for businesses is ready.
          </p>
          <div className="st-acts">
            <a className="pill pill-purple" href={draftUrl}>
              Open email app
            </a>
            <button type="button" className="pill st-quiet" onClick={clear}>
              Use a different email
            </button>
          </div>
        </div>
      ) : (
        <form aria-label="Register interest" onSubmit={prepareEmail}>
          <label htmlFor="business-interest-email">Work email</label>
          <input
            id="business-interest-email"
            type="email"
            autoComplete="email"
            placeholder="you@yourbusiness.com"
            maxLength={254}
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <button type="submit" className="pill pill-purple">
            Tell me when it&apos;s ready
          </button>
        </form>
      )}
      <p className="st-card__note">
        If you send it, we’ll use your email only to tell you about TipMe for
        businesses. Working for yourself?{' '}
        <Link href="/sign-up">You can start today</Link>.
      </p>
    </div>
  );
}
