import type { CSSProperties, ReactNode } from 'react';
import { Container } from '@tipme/ui';
import { Tick } from '@/components/marketing/v2-icons';

const delay = (d: string) => ({ '--d': d }) as CSSProperties;

/**
 * Sign-in and business sign-up in the marketing design system (the home, /for-businesses): a
 * purple label, a serif title with one accent phrase, a lede and short true promises on the left,
 * the form in one cream card on the right. `aside` is an optional picture under the promises.
 * Its styles (marketing-v2.css and v2-auth.css) come with the page's <MarketingSheet>: sign-in's
 * and sign-up's pages render theirs, so a prefetch of either never preloads them.
 */
export function V2AuthStage({
  kicker,
  title,
  lede,
  promises,
  aside,
  children,
}: {
  kicker: string;
  /** The title; wrap the accent phrase in <em>. */
  title: ReactNode;
  lede: ReactNode;
  promises: readonly string[];
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main id="main" tabIndex={-1} className="v2-page v2a-page">
      <Container className="v2a-stage">
        <div className="v2a-intro">
          <span className="v2-kicker v2-up">{kicker}</span>
          <h1 className="v2a-title v2-up" style={delay('.08s')}>
            {title}
          </h1>
          <p className="v2a-lede v2-up" style={delay('.16s')}>
            {lede}
          </p>
          <ul className="v2a-promises v2-up" style={delay('.24s')}>
            {promises.map((promise) => (
              <li key={promise}>
                <Tick />
                {promise}
              </li>
            ))}
          </ul>
          {aside}
        </div>
        <div className="v2a-card v2-up" style={delay('.12s')}>
          {children}
        </div>
      </Container>
    </main>
  );
}
