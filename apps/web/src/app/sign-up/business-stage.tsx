import type { CSSProperties, ReactNode } from 'react';
import { Container } from '@tipme/ui';
import { IndigoQr } from '@/components/marketing/indigo-qr';
import { Tick } from '@/components/marketing/v2-icons';
import '../marketing-v2.css';
import './business-signup.css';

/** What the person has typed so far, drawn as the page their customers will see. */
export type BusinessDraft = { name: string; slug: string; location: string };

const delay = (d: string) => ({ '--d': d }) as CSSProperties;

export const EMPTY_DRAFT: BusinessDraft = { name: '', slug: '', location: '' };

/**
 * Business sign-up's stage (/sign-up?for=business), in the marketing design system and matching
 * /for-businesses: the promise and a live sketch of the business's page on the left, the steps in
 * one card on the right. The sketch only repeats what the form holds; nothing here is saved or
 * sent. Words of the form itself are unchanged.
 */
export function BusinessStage({
  promises,
  draft,
  host,
  children,
}: {
  promises: readonly string[];
  draft: BusinessDraft;
  host: string;
  children: ReactNode;
}) {
  // The sketch is a picture of the live address; on a developer's machine it still reads like one.
  const shownHost = /^(localhost|127\.)/.test(host) ? 'usetipme.xyz' : host;
  const name = draft.name.trim();
  return (
    <main id="main" tabIndex={-1} className="v2-page bsu-page">
      <Container className="bsu-stage">
        <div className="bsu-intro">
          <span className="v2-kicker v2-up">For businesses</span>
          <h1 className="bsu-title v2-up" style={delay('.08s')}>
            Your business, <em>on TipMe.</em>
          </h1>
          <p className="bsu-lede v2-up" style={delay('.16s')}>
            One QR code for each place. Tips reach your staff, and you see what
            customers say.
          </p>
          <ul className="bsu-promises v2-up" style={delay('.24s')}>
            {promises.map((promise) => (
              <li key={promise}>
                <Tick />
                {promise}
              </li>
            ))}
          </ul>
          <div
            className="bsu-sketch v2-up"
            style={delay('.32s')}
            role="group"
            aria-label="A sketch of your page, as you fill it in"
          >
            <div className="bsu-sketch__top">
              <span className="bsu-sketch__logo" aria-hidden="true">
                {name ? [...name][0]?.toUpperCase() : '·'}
              </span>
              <div className="bsu-sketch__who">
                <strong className={name ? '' : 'is-empty'}>
                  {name || 'Your business'}
                </strong>
                <span className={draft.location ? '' : 'is-empty'}>
                  {draft.location || 'Your first location'}
                </span>
              </div>
            </div>
            <p className="bsu-sketch__address">
              {shownHost}/b/{draft.slug || 'your-business'}
            </p>
            <IndigoQr className="bsu-sketch__qr" sizes="96px" />
          </div>
        </div>
        <div className="bsu-card v2-up" style={delay('.12s')}>
          {children}
        </div>
      </Container>
    </main>
  );
}
