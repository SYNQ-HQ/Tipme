import { Fragment } from 'react';
import { STATEMENT_WORDS } from '@/lib/landing/copy';

/**
 * The purple statement. Every word is server HTML at low opacity; the driver only toggles .on
 * as the block scrolls through the window. The visible copy is hidden from screen readers (it
 * would be read word by word); the section's label carries the sentence.
 */
export function Statement() {
  return (
    <div className="wrap">
      <section
        className="stmt pat"
        data-scene="purple"
        aria-label="They made your day. Tell them in two taps."
      >
        <p id="stmt" aria-hidden="true">
          {STATEMENT_WORDS.map((w, i) => (
            <Fragment key={i}>
              {i > 0 && ' '}
              <span className={w.hl ? 'w p' : 'w'}>{w.text}</span>
            </Fragment>
          ))}
        </p>
      </section>
    </div>
  );
}
