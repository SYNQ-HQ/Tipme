'use client';
import { useState } from 'react';
import {
  BUSINESS_NAME_CHANGES_A_YEAR,
  BUSINESS_NAME_LIMIT,
  BUSINESS_NAME_NOTICES,
  type BusinessDetail,
  type BusinessNameState,
} from '@tipme/contracts';
import { askNewName, cancelNewName } from '@/lib/business/name-api';
import {
  ALL_USED,
  nameAnswer,
  nameDay,
  nameLine,
  nameProblem,
} from '@/lib/redesign-name';
import { Pair } from './parts';
import { Field, Main, Problem, SetSheet } from './settings-parts';

/**
 * A business's new name (approved on the review board, batch 49, 1 Jan 2027; ADR-0030). TipMe checks it
 * first, so customers see the old one until then. Only a verified business's owners have it
 * (`nameChange`), and anyone else sees today's Details.
 */
export type NewName = ReturnType<typeof useNewName>;

export function useNewName(
  business: BusinessDetail,
  onChange: (next: BusinessDetail) => void,
  say: (words: string) => void,
) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  // "Cancel" goes with the panel it was in: the keyboard carries on from "Change name".
  const [back, setBack] = useState(false);
  const state = business.nameChange;
  const take = (nameChange: BusinessNameState, words: string) => {
    onChange({ ...business, nameChange });
    say(words);
  };
  return {
    business,
    state,
    busy,
    problem,
    back,
    ask: () => setOpen(true),
    cancel: async () => {
      if (busy || !state?.waiting) return;
      setBusy(true);
      setProblem('');
      const result = await cancelNewName(business.id, state.waiting.id);
      setBusy(false);
      if (!result.ok)
        return setProblem('That didn’t cancel. Please try again.');
      setBack(true);
      // TipMe may have decided it a moment before: the page then says what.
      take(result.data, 'Cancelled');
    },
    sheet: open && state && (
      <NameSheet
        business={business}
        state={state}
        onClose={() => setOpen(false)}
        onSent={(next) => {
          setOpen(false);
          setBack(false);
          take(next, 'Sent. We’ll email you');
        }}
      />
    ),
  };
}

/** Above the details: the name TipMe is checking, or why the last one wasn't approved. */
export function BusinessNameNews({ of }: { of: NewName }) {
  const { business, state } = of;
  if (state?.waiting)
    return (
      <section className="dr-panel" role="status">
        <h2>We’re checking “{state.waiting.name}”</h2>
        <p className="dr-soft">Customers see {business.name} until then.</p>
        <button
          type="button"
          className="dr-btn dr-btn--quiet dr-btn--small"
          aria-busy={of.busy}
          onClick={() => void of.cancel()}
        >
          Cancel
        </button>
        <Problem text={of.problem} />
      </section>
    );
  if (!state?.refused) return null;
  const { title, body } = BUSINESS_NAME_NOTICES.refused(
    state.refused.name,
    state.refused.refusal,
  );
  return (
    <section className="dr-panel" role="status">
      <h2>{title}</h2>
      <p className="dr-soft">{body}</p>
      {business.plan === 'pro' && (
        <button
          type="button"
          className="dr-btn dr-btn--purple dr-btn--small"
          onClick={of.ask}
        >
          Try another name
        </button>
      )}
    </section>
  );
}

/** Under the locked name. */
export function BusinessNameLine({ of }: { of: NewName }) {
  const { business, state } = of;
  const line = state ? nameLine(business.plan, state) : 'none';
  if (line === 'none') return null;
  return (
    <p className="dr-hint">
      {line === 'change' ? (
        <button
          type="button"
          autoFocus={of.back}
          className="dr-inline"
          onClick={of.ask}
        >
          Change name
        </button>
      ) : (
        <>
          New names come with{' '}
          <a className="dr-inline" href="#plan">
            Business Pro
          </a>
          .
        </>
      )}
    </p>
  );
}

function NameSheet({
  business,
  state,
  onClose,
  onSent,
}: {
  business: BusinessDetail;
  state: BusinessNameState;
  onClose: () => void;
  onSent: (next: BusinessNameState) => void;
}) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState('');
  const [problem, setProblem] = useState('');
  if (state.nextOn)
    return (
      <SetSheet title={ALL_USED} onClose={onClose}>
        <p className="dr-soft">
          You can change it again from {nameDay(state.nextOn)}.
        </p>
        <Main type="button" onClick={onClose}>
          Done
        </Main>
      </SetSheet>
    );
  return (
    <SetSheet title="Change name" busy={busy} onClose={onClose}>
      <form
        noValidate
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy) return;
          const said = nameProblem(name, business.name);
          setWrong(said ?? '');
          setProblem('');
          if (said) return;
          setBusy(true);
          const result = await askNewName(business.id, name);
          setBusy(false);
          if (result.ok) onSent(result.data);
          else setProblem(nameAnswer(result.code));
        }}
      >
        <Field
          label="New name"
          maxLength={BUSINESS_NAME_LIMIT}
          autoComplete="off"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            setWrong('');
          }}
          error={wrong}
          hint={`TipMe checks it first. Your address and printed codes keep working.${state.bankChecked ? ' You may need to add your bank account again afterwards.' : ''}`}
        />
        <dl className="dr-pairs dr-namesleft">
          <Pair label="Changes left this year">
            {state.left} of {BUSINESS_NAME_CHANGES_A_YEAR}
          </Pair>
        </dl>
        <Problem text={problem} />
        <Main busy={busy}>Send for checking</Main>
      </form>
    </SetSheet>
  );
}
