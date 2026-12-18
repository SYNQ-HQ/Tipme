import type { BusinessDetail } from '@tipme/contracts';

// Business sign-up, Task D5: while TipMe checks a new business, what happens next. No date is
// promised (as today); nothing here says approved.

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? '';

export function WaitingSteps({
  business,
  email,
  sharesOn,
}: {
  business: BusinessDetail;
  /** The login's own email, where TipMe writes. */
  email: string | null;
  /**
   * The `business_shares` switch. Money (and its bank account) works only while it is on, so the
   * bank step and its "while you wait" mention show only then.
   */
  sharesOn: boolean;
}) {
  const first = firstName(business.contact.name);
  const location = business.locations.find((place) => !place.closed);
  const sent = new Date(business.appliedAt).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return (
    <section
      className="business-waiting"
      aria-labelledby="business-waiting-title"
    >
      <h2 id="business-waiting-title">
        Waiting for TipMe to check your business.
      </h2>
      <p>
        {first ? `Thanks, ${first}. ` : 'Thanks. '}TipMe staff check{' '}
        {business.name}’s name, address and contact.{' '}
        {email
          ? `We’ll email you at ${email} as soon as it’s done.`
          : 'We’ll email you as soon as it’s done.'}
      </p>
      <h3 id="business-waiting-next">What happens next</h3>
      <ol
        className="business-waiting__steps"
        aria-labelledby="business-waiting-next"
      >
        <li data-done="true">
          <strong>Sent to TipMe</strong>
          <span>{sent}</span>
        </li>
        <li>
          <strong>TipMe checks your details</strong>
          <span>We may email you a question.</span>
        </li>
        <li>
          <strong>Your codes go live</strong>
          <span>
            {location
              ? `Print one for ${location.name}.`
              : 'Print one for each location.'}
          </span>
        </li>
        {sharesOn && (
          <li>
            <strong>Add your bank account</strong>
            <span>
              {business.name
                ? `So tips for ${business.name} can be paid to you.`
                : 'So your tips can be paid to you.'}
            </span>
          </li>
        )}
        <li>
          <strong>Invite your staff</strong>
          <span>Each gets their own page.</span>
        </li>
      </ol>
      <p className="business-waiting__meanwhile">
        <strong>While you wait</strong>{' '}
        {sharesOn
          ? 'You can add your logo, invite staff and set up your bank account now. Nothing goes live until you’re verified.'
          : 'You can add your logo and invite staff now. Nothing goes live until you’re verified.'}
      </p>
    </section>
  );
}
