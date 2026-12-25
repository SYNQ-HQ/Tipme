import type { ReactNode } from 'react';

/** A page with one thing to say: the heart when it may show, the words, the way on. */
export function PubQuiet({
  title,
  heart,
  after,
  actions,
  children,
}: {
  title: string;
  /** Drawn above the words. */
  heart?: ReactNode;
  /** Under the words. */
  after?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="pub-one">
      <section className="pub-card">
        {heart}
        {/* Read out when the words change while the page stays. */}
        <div aria-live="polite">
          {/* The payment page moves the focus to `data-pay-heading` when its screen changes. */}
          <h1 tabIndex={-1} data-pay-heading>
            {title}
          </h1>
          <p className="pub-lede">{children}</p>
        </div>
        {after}
        {actions && <div className="pub-acts">{actions}</div>}
      </section>
    </div>
  );
}
