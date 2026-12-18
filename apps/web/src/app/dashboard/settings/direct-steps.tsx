import type { ReactNode } from 'react';
import type { DirectStep } from '@/lib/direct-get-paid-steps';

const STATE_WORDS: Record<DirectStep['state'], string> = {
  done: 'Done',
  todo: 'To do',
  waiting: 'Waiting',
  checking: 'Checking…',
  later: '',
};

/**
 * The direct page's three Getting paid steps (audit #13), numbered, each with its state. A later
 * step says which one it waits for and shows nothing else, so only the current step's action is
 * out. Keeps the #payments id the setup links use; the bank card inside keeps #get-paid.
 */
export function DirectSteps({
  steps,
  body,
}: {
  steps: readonly DirectStep[];
  /** A step's content: its card. A later step's is drawn hidden. */
  body: (step: DirectStep) => ReactNode;
}) {
  const current = steps.find((step) => step.state === 'todo');
  return (
    <ol
      id="payments"
      className="direct-steps"
      aria-label="Get paid in three steps"
    >
      {steps.map((step) => (
        <li
          key={step.n}
          className={`direct-step direct-step--${step.state}`}
          aria-current={step === current ? 'step' : undefined}
        >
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
          {/* Hidden, not left out, while later: the bank card keeps its read (and its place) so
              the steps never flip or read twice. */}
          <div
            className="direct-step__body"
            hidden={step.state === 'later' || undefined}
          >
            {body(step)}
          </div>
        </li>
      ))}
    </ol>
  );
}
