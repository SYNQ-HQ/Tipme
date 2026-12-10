import type { CSSProperties, ReactNode } from 'react';
import { Tick } from '@/components/marketing/v2-icons';
import { IndigoQr } from '@/components/marketing/indigo-qr';

/** What the person has typed so far, drawn as the page their customers will see. */
export type BusinessDraft = {
  name: string;
  slug: string;
  location: string;
  locationSlug: string;
  /** An object URL of the chosen logo, for the preview only (never uploaded from here). */
  logo: string | null;
};

export const EMPTY_DRAFT: BusinessDraft = {
  name: '',
  slug: '',
  location: '',
  locationSlug: '',
  logo: null,
};

/** Where the person is in business sign-up. */
export type BusinessStageStep = 'email' | 'code' | 'business' | 'location';

const delay = (d: string) => ({ '--d': d }) as CSSProperties;

// The card's own heading on the email step; the code step and the business steps bring theirs.
const ACCOUNT_HEADINGS: Partial<
  Record<BusinessStageStep, { title: string; text: string }>
> = {
  email: {
    title: 'Start with your email.',
    text: 'It becomes your business’s contact for TipMe.',
  },
};

/** The email step's heading, placed by the flow under the progress. */
export function BusinessStepHeading({ step }: { step: BusinessStageStep }) {
  const heading = ACCOUNT_HEADINGS[step];
  if (!heading) return null;
  return (
    <div className="bsu-card__head" key={step}>
      <h2>{heading.title}</h2>
      <p>{heading.text}</p>
    </div>
  );
}

// After "Send to TipMe": what really happens next (create-business.tsx, the verified badge).
const NEXT = [
  { title: 'You send it', text: 'Your business and first location' },
  { title: 'TipMe checks it', text: 'Name, address and contact' },
  { title: 'Codes go live', text: 'Print them and invite your team' },
] as const;

/**
 * Business sign-up (/sign-up?for=business), in the marketing design system (10 Dec 2026). On the
 * left, the steps in one card. On the right, a purple panel with the page customers will see,
 * building as the form is filled in, and what happens after it is sent. The preview only repeats
 * what the form holds; nothing in it is saved or sent. The form's own words are unchanged.
 * Its styles (business-stage.css) come with sign-up's <MarketingSheet page="sign-up">, rendered
 * by the page on every visit, so they are there before the business path is picked.
 */
export function BusinessStage({
  promises,
  draft,
  host,
  step,
  children,
}: {
  promises: readonly string[];
  draft: BusinessDraft;
  host: string;
  step: BusinessStageStep;
  children: ReactNode;
}) {
  // The preview is a picture of the live address; on a developer's machine it still reads like one.
  const shownHost = /^(localhost|127\.)/.test(host) ? 'usetipme.xyz' : host;
  const name = draft.name.trim();
  const location = draft.location.trim();
  const nextAt = step === 'location' ? 0 : -1;

  return (
    <main id="main" tabIndex={-1} className="v2-page bsu-page">
      <div className="v2-container bsu-grid">
        <div className="bsu-left">
          <span className="v2-kicker v2-up">For businesses</span>
          <h1 className="bsu-title v2-up" style={delay('.08s')}>
            Your business, <em>on TipMe.</em>
          </h1>
          <p className="bsu-lede v2-up" style={delay('.16s')}>
            One QR code for each place. Tips reach your staff, and you see what
            customers say.
          </p>
          <div className="bsu-card auth-card v2-up" style={delay('.22s')}>
            {children}
          </div>
          <ul className="bsu-promises v2-up" style={delay('.3s')}>
            {promises.map((promise) => (
              <li key={promise}>
                <Tick />
                {promise}
              </li>
            ))}
          </ul>
        </div>

        <aside
          className="bsu-panel v2-up"
          style={delay('.2s')}
          aria-label="A preview of your business’s page, as you fill it in"
        >
          <svg
            className="bsu-panel__waves"
            viewBox="0 0 400 500"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M-20 380 C80 300 160 440 260 340 S380 260 440 300"
              fill="none"
              stroke="#9B66FF"
              strokeWidth="40"
              strokeLinecap="round"
            />
            <path
              d="M-20 120 C60 60 140 160 240 90 S380 40 440 80"
              fill="none"
              stroke="#8A4DFC"
              strokeWidth="28"
              strokeLinecap="round"
            />
          </svg>

          <p className="bsu-panel__label">
            <span className="bsu-panel__dot" aria-hidden="true" />
            What your customers will see
          </p>

          {/* The location page as customers meet it: the business header always on top. */}
          <div className="bsu-phone" aria-hidden="true">
            <div className="bsu-phone__notch" />
            <div className="bsu-phone__head">
              <span
                className="bsu-phone__logo"
                data-filled={name || draft.logo ? 'true' : undefined}
              >
                {draft.logo ? (
                  // An object URL from the file the person chose; never leaves the browser.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={draft.logo} alt="" />
                ) : name ? (
                  [...name][0]?.toUpperCase()
                ) : null}
              </span>
              <div className="bsu-phone__who">
                <strong data-empty={name ? undefined : 'true'}>
                  {name || 'Your business'}
                </strong>
                <span data-empty={location ? undefined : 'true'}>
                  {location || 'Your first location'}
                </span>
              </div>
            </div>
            <p className="bsu-phone__check">
              <span aria-hidden="true" />
              Waiting for TipMe’s check
            </p>
            {/* The address as chips, so the form's own hint stays the one place it is written. */}
            <div className="bsu-phone__address">
              <span>{shownHost}</span>
              <i>›</i>
              <span>b</span>
              <i>›</i>
              <span data-filled={draft.slug ? 'true' : undefined}>
                {draft.slug || 'your-business'}
              </span>
              {draft.locationSlug && (
                <>
                  <i>›</i>
                  <span data-filled="true">{draft.locationSlug}</span>
                </>
              )}
            </div>
            <p className="bsu-phone__ask">Who served you?</p>
            <ul className="bsu-phone__people">
              {[0, 1, 2].map((i) => (
                <li key={i} style={delay(`${i * 0.15}s`)}>
                  <span />
                  <i />
                </li>
              ))}
            </ul>
            <p className="bsu-phone__team">
              Your team appears here once they join.
            </p>
          </div>

          <div className="bsu-qr" aria-hidden="true">
            <div className="bsu-qr__bounce">
              <IndigoQr className="bsu-qr__code" sizes="88px" />
              <span>{location || 'First location'}</span>
            </div>
          </div>

          <ol className="bsu-next" aria-label="What happens after you send it">
            {NEXT.map((item, index) => (
              <li
                key={item.title}
                data-state={index === nextAt ? 'next' : undefined}
              >
                <span className="bsu-next__n" aria-hidden="true">
                  {index + 1}
                </span>
                <span className="bsu-next__words">
                  <strong>{item.title}</strong>
                  <span>{item.text}</span>
                </span>
              </li>
            ))}
          </ol>
        </aside>
      </div>
    </main>
  );
}
