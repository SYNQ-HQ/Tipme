'use client';
import { useId, useRef, useState, type FormEvent } from 'react';
import { CURRENT_FEE_POLICY } from '@tipme/domain';
import {
  SUPPORT_BODY_LIMIT,
  SUPPORT_TOPIC_WORDS,
  SUPPORT_TOPICS,
} from '@tipme/contracts';
import { useHelp } from '@/app/dashboard/help/use-help';
import { useRecipient } from '@/components/account/recipient-context';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { useOnline } from '@/components/use-online';
import { PILOT_NOTICE_SUPPORT_EMAIL } from '@/lib/pilot';
import { madeOn } from '@/lib/poster-campaigns';
import { quickAnswers, requestTag, smallestTipMinor } from '@/lib/poster-help';
import { lengthWords } from '@/lib/redesign-extras';
import { usePlanFees } from '@/lib/use-plan-fees';
import { Bone, Sentence } from './parts';

/**
 * The redesigned Help (approved on the review board, 24 Dec 2026). Drawing only: the reads, the
 * checks and the words for a refusal are use-help.ts, which today's page calls too.
 */
export function RedesignHelp() {
  const id = useId();
  const help = useHelp();
  const online = useOnline();
  const field = useRef<HTMLTextAreaElement>(null);
  const [sent, setSent] = useState(false);
  const counter = lengthWords(help.length, SUPPORT_BODY_LIMIT);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (help.busy || !online) return;
    setSent(false);
    if (await help.send()) setSent(true);
    else field.current?.focus();
  };

  return (
    <>
      <div className="dr-title">
        <h1>Help</h1>
      </div>
      <div role="status">
        {sent && (
          <div className="dr-sent">
            <NavIcon name="check" />
            <span>
              <b>Sent</b>
              We’ll reply by email.
            </span>
          </div>
        )}
      </div>
      <div className="dr-two">
        <form
          className="dr-panel"
          aria-label="Send to TipMe support"
          noValidate
          onSubmit={(event) => void submit(event)}
        >
          <h2 id={`${id}-topic`}>What do you need help with?</h2>
          <div className="dr-seg" role="group" aria-labelledby={`${id}-topic`}>
            {SUPPORT_TOPICS.map((topic) => (
              <button
                key={topic}
                type="button"
                aria-pressed={help.topic === topic}
                onClick={() => help.setTopic(topic)}
              >
                {SUPPORT_TOPIC_WORDS[topic]}
              </button>
            ))}
          </div>
          <label className="dr-field" htmlFor={`${id}-body`}>
            Tell us what happened
          </label>
          <textarea
            ref={field}
            id={`${id}-body`}
            className="dr-input dr-input--words"
            rows={5}
            value={help.body}
            aria-invalid={help.error ? true : undefined}
            aria-describedby={`${id}-hint ${id}-error`}
            onChange={(event) => {
              help.setBody(event.target.value);
              setSent(false);
            }}
          />
          <p id={`${id}-hint`} className="dr-fine">
            {counter.words && (
              <span className={counter.over ? 'dr-over' : undefined}>
                {counter.words}{' '}
              </span>
            )}
            Leave out card numbers and codes.
          </p>
          <p id={`${id}-error`} className="dr-problem" role="alert">
            {help.error}
          </p>
          <button
            type="submit"
            className="dr-btn dr-btn--purple"
            disabled={!online || help.busy}
          >
            {help.busy
              ? 'Sending…'
              : online
                ? 'Send'
                : 'Send when you’re back online'}
          </button>
          {help.mine.data?.proLine && (
            <p className="dr-fine">
              You’re on Pro, so yours are answered first.
            </p>
          )}
        </form>
        <div className="dr-helpside">
          <Requests mine={help.mine} />
          <QuickAnswers />
        </div>
      </div>
      <footer className="dr-foot">
        <p>
          You can also email{' '}
          <a
            className="dr-foot__mail"
            href={`mailto:${PILOT_NOTICE_SUPPORT_EMAIL}`}
          >
            {PILOT_NOTICE_SUPPORT_EMAIL}
          </a>
        </p>
      </footer>
    </>
  );
}

function Requests({ mine }: { mine: ReturnType<typeof useHelp>['mine'] }) {
  const [busy, setBusy] = useState(false);
  const requests = mine.data?.requests;
  return (
    <section className="dr-card" aria-labelledby="dr-requests">
      <div className="dr-card__top">
        <h2 id="dr-requests">Your requests</h2>
      </div>
      {requests ? (
        requests.length === 0 ? (
          <p className="dr-quiet">None yet.</p>
        ) : (
          <ul className="dr-people">
            {requests.map((request) => {
              const tag = requestTag(request.status);
              return (
                <li key={request.id} className="dr-row">
                  <span className="dr-row__words">
                    <b>{SUPPORT_TOPIC_WORDS[request.topic]}</b>
                    <small>Sent {madeOn(request.createdAt)}</small>
                  </span>
                  <span
                    className={`dr-tag dr-tag--${tag.tone === 'warn' ? 'wait' : 'plain'}`}
                  >
                    {tag.word}
                  </span>
                </li>
              );
            })}
          </ul>
        )
      ) : mine.error ? (
        <div role="alert">
          <p className="dr-quiet">
            They didn’t load. You can still send a new one.
          </p>
          <div className="dr-acts">
            <button
              type="button"
              className="dr-btn dr-btn--white dr-btn--small"
              aria-busy={busy}
              onClick={() => {
                if (busy) return;
                setBusy(true);
                void mine.reload().finally(() => setBusy(false));
              }}
            >
              Try again
            </button>
          </div>
        </div>
      ) : (
        <div role="status" className="dr-bones">
          <span className="sr-only">Loading your requests</span>
          <Bone height={44} />
          <Bone height={44} />
        </div>
      )}
    </section>
  );
}

/** Only what live data backs (poster-help.ts); nothing is drawn while neither answer is known. */
function QuickAnswers() {
  const { profile } = useRecipient();
  const fees = usePlanFees();
  const read = fees.state === 'read' ? fees.fees : null;
  const answers = quickAnswers({
    keepFree: read && 100 - read.freePercent,
    keepPro: read && 100 - read.proPercent,
    minTipMinor: smallestTipMinor(
      profile.tipAmounts,
      CURRENT_FEE_POLICY.minTipMinor,
    ),
  });
  if (answers.length === 0) return null;
  return (
    <section className="dr-card" aria-labelledby="dr-answers">
      <div className="dr-card__top">
        <h2 id="dr-answers">Quick answers</h2>
      </div>
      {answers.map((answer) => (
        <details key={answer.q} className="dr-why dr-why--in">
          <summary>{answer.q}</summary>
          <p>
            <Sentence text={answer.a} />
          </p>
        </details>
      ))}
    </section>
  );
}
