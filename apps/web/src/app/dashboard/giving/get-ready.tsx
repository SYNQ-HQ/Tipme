import type { JSX } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Lamp } from '@tipme/ui';
import { getReadySteps } from '@/lib/giving/get-ready';

const WORDS = GIVING_COPY.setup.getReady;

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
          return (
            <li
              key={id}
              aria-current={state === 'current' ? 'step' : undefined}
              data-state={state}
            >
              <Lamp tone={state === 'done' ? 'purple' : 'off'} />
              <span className="giving-ready__body">
                <span>
                  {id === 'categories' ? (
                    <a href="#categories">{WORDS.categoriesLink}</a>
                  ) : id === 'send' && state === 'current' ? (
                    <a href="#verification">{name}</a>
                  ) : (
                    name
                  )}
                  <span className="sr-only">
                    {' '}
                    {state === 'done'
                      ? WORDS.done
                      : state === 'current'
                        ? WORDS.next
                        : WORDS.notYet}
                  </span>
                </span>
                {id === 'send' && state === 'current' && (
                  <span className="tm-hint">
                    {organisation.verification === 'more_needed'
                      ? WORDS.moreHint
                      : WORDS.sendHint}
                  </span>
                )}
                {id === 'checking' && state === 'current' && (
                  <span className="tm-hint">{WORDS.checkingHint}</span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
