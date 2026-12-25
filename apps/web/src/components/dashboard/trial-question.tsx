'use client';
import { useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  TRIAL_COMMENT_MAX,
  type TrialSaved,
  type TrialCard,
} from '@tipme/contracts';
import { Button, Slip } from '@tipme/ui';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { PosterSheet } from '@/components/dashboard-poster/poster-sheet';
import { apiFetch } from '@/lib/session-client';
import {
  EASE_CHOICES,
  EASIER_CHOICES,
  EMPTY_DRAFT,
  HARD_CHOICES,
  TRIAL_CARD_WORDS,
  pressHard,
  answerToSend,
  type TrialDraft,
} from '@/lib/trial-feedback';
import { TrialCardContext, type TrialCardValue } from './trial-card-context';

/** Which dashboard's own card, chips and buttons it is drawn with. */
export type TrialQuestionLook = 'redesign' | 'poster' | 'today';

const LOOKS: Record<
  TrialQuestionLook,
  { sheet: string; chip: string; input: string; send: string; quiet: string }
> = {
  redesign: {
    sheet: 'trialq',
    chip: 'trialq__chip',
    input: 'dr-input trialq__text',
    send: 'dr-btn dr-btn--black dr-btn--full',
    quiet: 'trialq__soft',
  },
  // The poster's Tips chips and Help fields, by their own scopes (dpt, dph).
  poster: {
    sheet: 'trialq dpt dph',
    chip: 'dpt-chipbtn',
    input: 'dph-inp',
    send: 'dph-send',
    quiet: 'trialq__soft dph-hint',
  },
  today: {
    sheet: 'trialq confirm-dialog',
    chip: 'business-note__tag',
    input: 'tm-input',
    send: 'tm-button tm-button--primary',
    quiet: 'trialq__soft tm-hint',
  },
};

/**
 * The dashboard trial's card on Home (approved on the review board, 25 Dec 2026): how easy the
 * dashboard is, or which of the two is easier. Only for someone in the trial, on the day the API says.
 * It never opens by itself, and waits while something about money or a bank is on Home (`waits`).
 */
export function TrialQuestion({
  look,
  waits,
}: {
  look: TrialQuestionLook;
  waits: boolean;
}) {
  const value = useContext(TrialCardContext);
  return (
    value && <Question key={value.card} {...value} look={look} waits={waits} />
  );
}

function Question({
  card,
  dashboard,
  putAway,
  look,
  waits,
}: TrialCardValue & { look: TrialQuestionLook; waits: boolean }) {
  const words = TRIAL_CARD_WORDS[card];
  const style = LOOKS[look];
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<TrialDraft>(EMPTY_DRAFT);
  const [step, setStep] = useState<'asking' | 'failed' | 'sent'>('asking');
  const [busy, setBusy] = useState(false);
  const done = useRef<HTMLButtonElement>(null);
  // "Send" goes with the questions: focus moves on to what replaced it.
  useEffect(() => {
    if (step === 'sent') done.current?.focus();
  }, [step]);

  // On their Home now, so staff can tell "asked" from "never asked". Lost, the next visit says it.
  useEffect(() => {
    if (!waits)
      void apiFetch<TrialSaved>('/v1/me/dashboard-trial/shown', {
        method: 'POST',
        body: { card },
      });
  }, [waits, card]);

  // The card is gone, and its buttons with it: focus goes to the page's heading.
  const finish = () => {
    setOpen(false);
    putAway();
    requestAnimationFrame(() => {
      const heading = document.querySelector<HTMLElement>('#main h1');
      if (!heading) return;
      if (!heading.hasAttribute('tabindex')) heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    });
  };
  const notNow = () => {
    void apiFetch<TrialSaved>('/v1/me/dashboard-trial/not-now', {
      method: 'POST',
      body: { card },
    });
    finish();
  };
  const answer = answerToSend(card, dashboard, draft);
  const send = async () => {
    if (busy || !answer) return;
    setBusy(true);
    const result = await apiFetch<TrialSaved>(
      '/v1/me/dashboard-trial/answers',
      { method: 'POST', body: answer },
    );
    setBusy(false);
    setStep(result.ok ? 'sent' : 'failed');
  };

  // Something about money came up: the card waits for it, but never closes on someone answering.
  if (waits && !open) return null;
  const buttons = { answer: () => setOpen(true), notNow };
  const sheet = (
    <PosterSheet
      open={open}
      onClose={step === 'sent' ? finish : () => setOpen(false)}
      title={step === 'sent' ? 'Thank you' : words.sheet}
      className={style.sheet}
      testId="trial-question"
      busy={busy}
    >
      {step === 'sent' ? (
        <>
          <p className={`${style.quiet} trialq__thanks`}>
            We’ll use your answers to make TipMe easier.
          </p>
          <button
            ref={done}
            type="button"
            className={style.send}
            onClick={finish}
          >
            Done
          </button>
        </>
      ) : (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <Asked
            card={card}
            style={style}
            draft={draft}
            onDraft={(change) => setDraft((was) => ({ ...was, ...change }))}
          />
          <p className={`${style.quiet} trialq__fine`}>
            Only the TipMe team sees this. Please leave out bank details and
            your PIN.
          </p>
          {step === 'failed' && (
            <p className="trialq__failed" role="alert">
              That didn’t send. Your answers are still here.
            </p>
          )}
          <button
            type="submit"
            className={style.send}
            disabled={!answer}
            aria-busy={busy}
          >
            {step === 'failed' ? 'Try again' : 'Send'}
          </button>
        </form>
      )}
    </PosterSheet>
  );
  return (
    <>
      <Card look={look} words={words} {...buttons} />
      {/* Home's purple ground has colours of its own: the poster's sheet hangs from the frame. */}
      {look === 'poster'
        ? createPortal(sheet, document.getElementById('main') ?? document.body)
        : sheet}
    </>
  );
}

function Card({
  look,
  words,
  answer,
  notNow,
}: {
  look: TrialQuestionLook;
  words: (typeof TRIAL_CARD_WORDS)[TrialCard];
  answer: () => void;
  notNow: () => void;
}) {
  if (look === 'today')
    return (
      <section aria-label="Your view" data-testid="trial-card">
        <Slip
          tone="neutral"
          title={words.card}
          live="none"
          actions={
            <>
              <Button variant="continue" onClick={answer}>
                Answer
              </Button>
              <Button variant="quiet" onClick={notNow}>
                Not now
              </Button>
            </>
          }
        >
          <p>{words.line}</p>
        </Slip>
      </section>
    );
  if (look === 'poster')
    return (
      <section
        className="dp-banner trialq-banner"
        aria-label="Your view"
        data-testid="trial-card"
      >
        <div className="dp-banner-ic">
          <NavIcon name="info" />
        </div>
        <div className="dp-banner-txt">
          <b>{words.card}</b>
          <small>{words.line}</small>
        </div>
        <button type="button" className="dp-banner-pill" onClick={answer}>
          Answer
        </button>
        <button
          type="button"
          className="dp-banner-pill trialq-banner__quiet"
          onClick={notNow}
        >
          Not now
        </button>
      </section>
    );
  return (
    <section
      className="dr-notice trialq-card"
      aria-label="Your view"
      data-testid="trial-card"
    >
      <span>
        <b>{words.card}</b>
        {words.line}
      </span>
      <span className="trialq-card__go">
        <button
          type="button"
          className="dr-btn dr-btn--black dr-btn--small"
          onClick={answer}
        >
          Answer
        </button>
        <button
          type="button"
          className="dr-btn dr-btn--small trialq-card__quiet"
          onClick={notNow}
        >
          Not now
        </button>
      </span>
    </section>
  );
}

function Asked({
  card,
  style,
  draft,
  onDraft,
}: {
  card: TrialCard;
  style: (typeof LOOKS)[TrialQuestionLook];
  draft: TrialDraft;
  onDraft: (change: Partial<TrialDraft>) => void;
}) {
  const id = useId();
  const chip = (key: string, word: string, on: boolean, press: () => void) => (
    <button
      key={key}
      type="button"
      className={style.chip}
      aria-pressed={on}
      onClick={press}
    >
      {word}
    </button>
  );
  const text = (label: string) => (
    <div className="trialq__q">
      <label className="trialq__label" htmlFor={`${id}-text`}>
        {label} <span className="trialq__opt">Optional</span>
      </label>
      <textarea
        id={`${id}-text`}
        className={style.input}
        rows={3}
        maxLength={TRIAL_COMMENT_MAX}
        value={draft.comment}
        onChange={(event) => onDraft({ comment: event.target.value })}
      />
    </div>
  );
  if (card === 'easier')
    return (
      <>
        <div className="trialq__q">
          <span className="trialq__label" id={`${id}-one`}>
            Choose one
          </span>
          <div
            className="trialq__one"
            role="group"
            aria-labelledby={`${id}-one`}
          >
            {EASIER_CHOICES.map(([key, word]) =>
              chip(key, word, draft.easier === key, () =>
                onDraft({ easier: key }),
              ),
            )}
          </div>
        </div>
        {text('Why?')}
      </>
    );
  return (
    <>
      <div className="trialq__q">
        <span className="trialq__label" id={`${id}-ease`}>
          1. How easy is your dashboard to use?
        </span>
        <div
          className="trialq__row"
          role="group"
          aria-labelledby={`${id}-ease`}
        >
          {EASE_CHOICES.map(([key, word]) =>
            chip(key, word, draft.ease === key, () => onDraft({ ease: key })),
          )}
        </div>
      </div>
      <div className="trialq__q">
        <span className="trialq__label" id={`${id}-hard`}>
          2. What was hard to do?
        </span>
        <p id={`${id}-many`} className={style.quiet}>
          Choose all that were hard.
        </p>
        <div
          className="trialq__many"
          role="group"
          aria-labelledby={`${id}-hard`}
          aria-describedby={`${id}-many`}
        >
          {HARD_CHOICES.map(([key, word]) =>
            chip(key, word, draft.hard.includes(key), () =>
              onDraft({ hard: pressHard(draft.hard, key) }),
            ),
          )}
        </div>
      </div>
      {text('3. What should we change?')}
    </>
  );
}
