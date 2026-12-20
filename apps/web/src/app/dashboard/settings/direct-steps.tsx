import type { ReactNode } from 'react';
import { currentStep, type DirectStep } from '@/lib/direct-get-paid-steps';

const STATE_WORDS: Record<DirectStep['state'], string> = {
  done: 'Done',
  todo: 'To do',
  waiting: 'Waiting',
  checking: 'Checking…',
  failed: 'Couldn’t check',
  later: '',
};

/**
 * The direct page's three Getting paid steps (audit #13), numbered, each with its state. A later
 * step says which one it waits for and shows nothing else (unless it keeps its card open, as step 3
 * waiting for the bank does), so only the current step's action is primary. Keeps the #payments
 * id the setup links use; the bank card inside keeps #get-paid.
 *
 * `plain` draws the same tree with no heads, no list semantics and no id: the cards as they were
 * before the steps (the account loading, failed, or none to set up). The tree never changes shape
 * between the two, so the bank card inside is never remounted (and never read twice).
 */
export function DirectSteps({
  steps,
  body,
  open,
  plain = false,
}: {
  steps: readonly DirectStep[];
  /** A step's content: its card. A later step's is drawn hidden unless `open` says otherwise. */
  body: (step: DirectStep) => ReactNode;
  /** A later step shown open anyway (a #get-paid link reaching the bank card). */
  open?: (step: DirectStep) => boolean;
  plain?: boolean;
}) {
  const current = currentStep(steps);
  return (
    <ol
      id={plain ? undefined : 'payments'}
      className="direct-steps"
      aria-label={plain ? undefined : 'Get paid in three steps'}
      role={plain ? 'none' : undefined}
    >
      {steps.map((step) => (
        <li
          key={step.n}
          className={
            plain ? undefined : `direct-step direct-step--${step.state}`
          }
          role={plain ? 'none' : undefined}
          aria-current={!plain && step === current ? 'step' : undefined}
        >
          {!plain && (
            <div className="direct-step__head">
              <span className="direct-step__n" aria-hidden="true">
                {step.state === 'done' ? '✓' : step.n}
              </span>
              <h3 className="direct-step__title">
                <span className="sr-only">Step {step.n}: </span>
                {step.title}
              </h3>
              <span className="direct-step__state">
                {step.state === 'later'
                  ? `After step ${step.after}`
                  : STATE_WORDS[step.state]}
              </span>
            </div>
          )}
          {/* Hidden, not left out, while later: the bank card keeps its read (and its place) so
              the steps never flip or read twice. */}
          <div
            className="direct-step__body"
            hidden={
              (!plain &&
                step.state === 'later' &&
                !step.keepOpen &&
                !open?.(step)) ||
              undefined
            }
          >
            {body(step)}
          </div>
        </li>
      ))}
    </ol>
  );
}
