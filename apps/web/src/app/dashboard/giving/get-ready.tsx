import type { JSX, ReactNode } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Lamp } from '@tipme/ui';
import {
  getReadySteps,
  type GetReadyStepId,
  type GetReadyStepState,
} from '@/lib/giving/get-ready';

const WORDS = GIVING_COPY.setup.getReady;
const STATE_WORDS: Record<GetReadyStepState, string> = {
  done: WORDS.done,
  current: WORDS.next,
  waiting: WORDS.notYet,
};

/** The line under a step's name: the categories link always, and what to do at the current step. */
function hintOf(
  id: GetReadyStepId,
  state: GetReadyStepState,
  verification: GivingOrganisationDetail['verification'],
): ReactNode {
  if (id === 'categories')
    return <a href="#categories">{WORDS.categoriesLink}</a>;
  if (state !== 'current') return null;
  if (id === 'send')
    return verification === 'more_needed' ? WORDS.moreHint : WORDS.sendHint;
  if (id === 'checking') return WORDS.checkingHint;
  return null;
}

/**
 * The owner's checklist while the organisation is pending (spec 2026-12-10): where they are on the
 * way to taking gifts, each step linked to the part of the page that moves it on. Nothing for
 * anyone else, nor once the organisation is verified or suspended.
 */
export function GetReadyChecklist({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}): JSX.Element | null {
  const steps = getReadySteps(organisation);
  if (!steps) return null;
  return (
    <section
      id="get-ready"
      aria-labelledby="get-ready-title"
      className="business-section giving-section giving-ready"
    >
      <h2 id="get-ready-title">{WORDS.title}</h2>
      <p>{WORDS.lead(organisation.name)}</p>
      <ol aria-label={WORDS.title} className="giving-ready__steps">
        {steps.map(({ id, state }) => {
          const name = WORDS.steps[id];
          const hint = hintOf(id, state, organisation.verification);
          return (
            <li
              key={id}
              aria-current={state === 'current' ? 'step' : undefined}
              data-state={state}
            >
              <Lamp tone={state === 'done' ? 'purple' : 'off'} />
              <span className="giving-ready__body">
                <span>
                  {id === 'send' && state === 'current' ? (
                    <a href="#verification">{name}</a>
                  ) : (
                    name
                  )}
                  <span className="sr-only"> {STATE_WORDS[state]}</span>
                </span>
                {hint && <span className="tm-hint">{hint}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
