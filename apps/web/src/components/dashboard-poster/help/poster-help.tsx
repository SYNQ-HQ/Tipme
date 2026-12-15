'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { CURRENT_FEE_POLICY } from '@tipme/domain';
import { SUPPORT_BODY_LIMIT, SUPPORT_TOPIC_WORDS } from '@tipme/contracts';
import { useHelp } from '@/app/dashboard/help/use-help';
import { madeOn } from '@/app/dashboard/campaigns/campaigns-view';
import { useRecipient } from '@/components/account/recipient-context';
import { PILOT_NOTICE_SUPPORT_EMAIL } from '@/lib/pilot';
import {
  HELP_STAMPS,
  quickAnswers,
  requestTag,
  smallestTipMinor,
} from '@/lib/poster-help';
import { usePlanFees } from '@/lib/use-plan-fees';
import { NavIcon } from '../nav-icons';
import { PosterSticker } from '../poster-sticker';
import { PosterToast } from '../withdraw/toast';
import { HintMoves } from './hint-moves';

const Mail = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M4 6h16v12H4zM4 7l8 6 8-6" />
  </svg>
);

/**
 * The poster Get help (reference SCREENS.help 1747–1761, handlers 1935–1936). Presentation only:
 * the reads, the checks and the words for a refusal come from useHelp(), the hook today's page
 * calls too. Not shown (plan flags): the "Which one?" picker (S4), a request's first line (S5),
 * the reference's Open / Solved words (S6), quick answers the product cannot promise (S7) and the
 * reply banner (S10). No response time is promised (owner ruling 7).
 */
export function PosterHelp() {
  const id = useId();
  const help = useHelp();
  const { profile } = useRecipient();
  const fees = usePlanFees();
  const [picked, setPicked] = useState<(typeof HELP_STAMPS)[number] | null>(
    null,
  );
  const [toast, setToast] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const focusTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(focusTimer.current), []);

  const pick = (stamp: (typeof HELP_STAMPS)[number]) => {
    window.clearTimeout(focusTimer.current);
    if (picked?.topic === stamp.topic) {
      setPicked(null);
      return;
    }
    setPicked(stamp);
    help.setTopic(stamp.topic);
    focusTimer.current = window.setTimeout(() => field.current?.focus(), 80);
  };

  const sendIt = async () => {
    if (help.body.trim() === '') {
      // Nothing to send: shake, focus, no request (reference sendhelp).
      setShake(false);
      requestAnimationFrame(() => setShake(true));
      field.current?.focus();
      return;
    }
    if (await help.send()) {
      setPicked(null);
      setToast('Sent. TipMe support will reply by email.');
    }
  };

  const rate = (percent: number) => 100 - percent;
  const answers = quickAnswers({
    keepFree: fees.state === 'read' ? rate(fees.fees.freePercent) : null,
    keepPro: fees.state === 'read' ? rate(fees.fees.proPercent) : null,
    minTipMinor: smallestTipMinor(
      profile.tipAmounts,
      CURRENT_FEE_POLICY.minTipMinor,
    ),
  });
  const requests = help.mine.data?.requests ?? null;
  const proLine = help.mine.data?.proLine ?? null;

  return (
    <div className="dp dph">
      <section className="dph-head" aria-labelledby={`${id}-hi`}>
        <PosterSticker
          kind="heart"
          style={
            { top: '-6px', right: '4%', '--sr': '12deg' } as React.CSSProperties
          }
        />
        <h1 id={`${id}-hi`} className="dph-hi dp-rl" tabIndex={-1}>
          We’ve got you.
        </h1>
        <p className="dph-sub dp-rl">
          Real people answer.{' '}
          {proLine ? (
            <span className="dph-protag">{proLine.replace(/\.$/, '')}</span>
          ) : (
            'Pro requests are answered first.'
          )}
        </p>
      </section>

      <h2 className="dph-h2 dp-rv">What do you need help with?</h2>
      <div
        className="dph-stamps dp-rv"
        role="group"
        aria-label="What do you need help with?"
      >
        {HELP_STAMPS.map((stamp, i) => (
          <button
            key={stamp.topic}
            type="button"
            className={`dph-stamp${i % 2 ? ' w' : ''}`}
            aria-pressed={picked?.topic === stamp.topic}
            onClick={() => pick(stamp)}
          >
            <span>
              <NavIcon name={stamp.icon} />
            </span>
            <b>{stamp.label}</b>
          </button>
        ))}
      </div>

      {picked && (
        <form
          className="dph-card dph-form dp-rv"
          aria-label="Send to TipMe support"
          onSubmit={(e) => {
            e.preventDefault();
            void sendIt();
          }}
          noValidate
        >
          <h2 className="dph-h2">Tell us what happened</h2>
          <textarea
            ref={field}
            id={`${id}-body`}
            className={`dph-inp${shake ? ' shake' : ''}`}
            placeholder="A sentence or two is enough."
            aria-label="Tell us what happened"
            aria-describedby={`${id}-hint`}
            aria-invalid={help.error ? true : undefined}
            value={help.body}
            rows={4}
            onChange={(e) => help.setBody(e.target.value)}
            onAnimationEnd={() => setShake(false)}
          />
          <p id={`${id}-hint`} className="dph-hint">
            {help.length} of {SUPPORT_BODY_LIMIT} characters. Please don’t
            include card numbers or codes.
          </p>
          {help.error && (
            <p role="alert" className="dph-err">
              {help.error}
            </p>
          )}
          <div>
            <button type="submit" className="dph-send" disabled={help.busy}>
              <Mail />
              {help.busy ? 'Sending…' : 'Send to TipMe support'}
            </button>
          </div>
        </form>
      )}

      <div className="dph-grid">
        <section className="dph-card dp-rv" aria-labelledby={`${id}-mine`}>
          <h2 id={`${id}-mine`} className="dph-h2">
            Your requests
          </h2>
          {requests === null ? null : requests.length === 0 ? (
            <p className="dph-none">None yet.</p>
          ) : (
            requests.map((request) => {
              const tag = requestTag(request.status);
              return (
                <div key={request.id} className="dph-row">
                  <div className="dph-txt">
                    <b>{SUPPORT_TOPIC_WORDS[request.topic]}</b>
                    <small>{madeOn(request.createdAt)}</small>
                  </div>
                  <span className={`dph-tag dph-tag-${tag.tone}`}>
                    {tag.tone === 'warn' && <i className="dph-dot" />}
                    {tag.word}
                  </span>
                </div>
              );
            })
          )}
        </section>
        {answers.length > 0 && (
          <section className="dph-card dp-rv" aria-labelledby={`${id}-quick`}>
            <h2 id={`${id}-quick`} className="dph-h2">
              Quick answers
            </h2>
            {answers.map((x) => (
              <details key={x.q} className="dph-qa">
                <summary>
                  {x.q}
                  <span aria-hidden="true">+</span>
                </summary>
                <p>{x.a}</p>
              </details>
            ))}
          </section>
        )}
      </div>
      <HintMoves id={id} />

      <p className="dph-mail">
        You can also email{' '}
        <a href={`mailto:${PILOT_NOTICE_SUPPORT_EMAIL}`}>
          {PILOT_NOTICE_SUPPORT_EMAIL}
        </a>
        .
      </p>
      {toast && <PosterToast text={toast} onDone={() => setToast(null)} />}
    </div>
  );
}
