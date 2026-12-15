'use client';
import type { ReactNode } from 'react';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { getReadyState } from '@/app/dashboard/giving/get-ready-state';
import type { BankHandle } from '@/lib/giving/giving-settlement-api';
import type { GetReadyStepId, GetReadyStepState } from '@/lib/giving/get-ready';
import { lampOf, stepHintShown } from '@/lib/poster-giving-verification';
import { NavIcon } from '../nav-icons';

// The poster Get ready (the Giving board's G11, 15 Dec 2026): the owner's six-step checklist with
// lamps, on a card at the top of the Giving home's "Set up." band. Presentation only: whether it
// shows and where each step stands are today's (getReadyState: the owner only, until the bank's
// name is checked, never while suspended), and each step's line and link are today's words. A link
// to #verification or #bank opens that row in place (the home's Setup).

const WORDS = GIVING_COPY.setup.getReady;
const STATE_WORDS: Record<GetReadyStepState, string> = {
  done: WORDS.done,
  current: WORDS.next,
  waiting: WORDS.notYet,
};

/** The line under a step's name, as today's checklist: the categories link, or what to do now. */
function lineOf(
  id: GetReadyStepId,
  verification: GivingOrganisationDetail['verification'],
  bankChecking: boolean,
): ReactNode {
  if (id === 'categories')
    return (
      <a className="dpgu-link" href="#categories">
        {WORDS.categoriesLink}
      </a>
    );
  if (id === 'send')
    return verification === 'more_needed' ? WORDS.moreHint : WORDS.sendHint;
  if (id === 'checking') return WORDS.checkingHint;
  if (id === 'bank')
    return bankChecking ? (
      WORDS.bankCheckingHint
    ) : (
      <>
        {WORDS.bankHint}{' '}
        <a className="dpgu-link" href="#bank">
          {WORDS.bankLink}
        </a>
      </>
    );
  return null;
}

export function PosterGetReady({
  organisation,
  bank,
}: {
  organisation: GivingOrganisationDetail;
  bank: BankHandle;
}) {
  const { steps, bankChecking } = getReadyState(organisation, bank);
  if (!steps) return null;
  return (
    <section
      id="get-ready"
      aria-labelledby="dpgu-ready-title"
      className="dpgu dpgu-card dpgu-ready"
    >
      <h3 id="dpgu-ready-title" className="dpgu-h3">
        {WORDS.title}
      </h3>
      <p className="dpgu-hint">{WORDS.lead(organisation.name)}</p>
      <ol aria-label={WORDS.title} className="dpgu-steps">
        {steps.map(({ id, state }) => {
          const name = WORDS.steps[id];
          const line = stepHintShown(id, state)
            ? lineOf(id, organisation.verification, bankChecking)
            : null;
          return (
            <li
              key={id}
              className={`dpgu-${lampOf(state)}`}
              aria-current={state === 'current' ? 'step' : undefined}
              data-state={state}
            >
              <span className="dpgu-lamp" aria-hidden="true">
                {state === 'done' && <NavIcon name="check" />}
              </span>
              <span className="dpgu-step">
                <b>
                  {state === 'current' && (id === 'send' || id === 'bank') ? (
                    <a
                      className="dpgu-link"
                      href={id === 'send' ? '#verification' : '#bank'}
                    >
                      {name}
                    </a>
                  ) : (
                    name
                  )}
                  <span className="dp-sr"> {STATE_WORDS[state]}</span>
                </b>
                {line && <span>{line}</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
