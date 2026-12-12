import type { JSX, ReactNode } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { Lamp } from '@tipme/ui';
import type { BankHandle } from '@/lib/giving/giving-settlement-api';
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
  bankChecking: boolean,
): ReactNode {
  if (id === 'categories')
    return <a href="#categories">{WORDS.categoriesLink}</a>;
  if (state !== 'current') return null;
  if (id === 'send')
    return verification === 'more_needed' ? WORDS.moreHint : WORDS.sendHint;
  if (id === 'checking') return WORDS.checkingHint;
  if (id === 'bank')
    return bankChecking ? (
      WORDS.bankCheckingHint
    ) : (
      <>
        {WORDS.bankHint} <a href="#bank">{WORDS.bankLink}</a>
      </>
    );
  return null;
}

/**
 * The owner's checklist until the organisation takes gifts (spec 2026-12-10, slice 3a): where they
 * are on the way, each step linked to the part of the page that moves it on. Verified, the last
 * step is the organisation's bank. Nothing for anyone else, once the bank is checked, or while
 * suspended.
 */
export function GetReadyChecklist({
  organisation,
  bank,
}: {
  organisation: GivingOrganisationDetail;
  bank: BankHandle;
}): JSX.Element | null {
  // A verified owner's checklist is the bank's: it waits for the bank to be read.
  const read = bank.read.kind === 'ready' ? bank.read.bank : undefined;
  const steps = getReadySteps({ ...organisation, bank: read });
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
          const hint = hintOf(
            id,
            state,
            organisation.verification,
            read?.nameCheck === 'review',
          );
          return (
            <li
              key={id}
              aria-current={state === 'current' ? 'step' : undefined}
              data-state={state}
            >
              <Lamp tone={state === 'done' ? 'purple' : 'off'} />
              <span className="giving-ready__body">
                <span>
                  {state === 'current' && (id === 'send' || id === 'bank') ? (
                    <a href={id === 'send' ? '#verification' : '#bank'}>
                      {name}
                    </a>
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
