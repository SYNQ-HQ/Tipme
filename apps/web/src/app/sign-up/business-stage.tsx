import type { CSSProperties, ReactNode } from 'react';
import { BusinessVisual } from '@/components/business-marketing/business-visual';
import { Tick } from '@/components/marketing/v2-icons';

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

/**
 * Business sign-up (/sign-up?for=business), in the marketing design system (10 Dec 2026): the
 * words, the steps in one card and the promises on the left, as on the other sign-up and sign-in
 * pages. On the right, what customers will see: /for-businesses' demo, a real card to press
 * through with a made-up business (it replaced a preview of empty placeholders the same day).
 * The form's own words are unchanged.
 * Its styles (business-stage.css) come with sign-up's <MarketingSheet page="sign-up">, rendered
 * by the page on every visit, so they are there before the business path is picked.
 */
export function BusinessStage({
  promises,
  children,
}: {
  promises: readonly string[];
  children: ReactNode;
}) {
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
        <aside className="bsu-aside" aria-labelledby="bsu-aside-title">
          <p
            className="bsu-aside__title v2-up"
            id="bsu-aside-title"
            style={delay('.2s')}
          >
            What your customers see. <span>Try it.</span>
          </p>
          <BusinessVisual delay=".28s" />
        </aside>
      </div>
    </main>
  );
}
