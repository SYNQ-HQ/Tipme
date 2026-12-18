import type { ReactNode } from 'react';
import { Container, Surface } from '@tipme/ui';

/** Sign-up and sign-in: an editorial welcome beside one floating card, like the public profile. */
export function AuthStage({
  title,
  lede,
  promises,
  after,
  children,
}: {
  title: string;
  /** Optional: a screen whose title says it all has none. */
  lede?: ReactNode;
  /** Under the lede: sign-up's link to come, from the landing claim (audit #23). */
  after?: ReactNode;
  /** Short, true reassurances shown beside the form. */
  promises?: readonly string[];
  children: ReactNode;
}) {
  return (
    <main id="main" tabIndex={-1} className="auth-page">
      <Container className="auth-stage">
        <div className="auth-intro">
          <h1 className="auth-title">{title}</h1>
          {lede && <p className="auth-lede">{lede}</p>}
          {after}
          {promises && (
            <ul className="auth-promises">
              {promises.map((promise) => (
                <li key={promise}>{promise}</li>
              ))}
            </ul>
          )}
        </div>
        <Surface material="instrument" className="auth-card">
          {children}
        </Surface>
      </Container>
    </main>
  );
}

/** Where someone is in a short flow; the current step is announced as such. */
export function AuthProgress({
  label,
  steps,
  current,
}: {
  label: string;
  steps: readonly string[];
  current: number;
}) {
  return (
    <ol className="auth-progress" aria-label={label}>
      {steps.map((step, index) => (
        <li
          key={step}
          className={
            index < current ? 'is-done' : index === current ? 'is-current' : ''
          }
          aria-current={index === current ? 'step' : undefined}
        >
          {step}
        </li>
      ))}
    </ol>
  );
}
