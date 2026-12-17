'use client';
import { useId } from 'react';
import { BUSINESS_NOTE_LIMIT, BUSINESS_NOTE_TAGS } from '@tipme/contracts';
import { returnHostOf } from '@/components/developer-return-link';
import { safeReturnHref } from '@/lib/return-back';
import { useBusinessNote } from '@/app/tip/[tipId]/use-business-note';
import { useRecognitionChoice } from '@/app/tip/[tipId]/use-recognition-choice';

// The poster tip receipt's note and choices (the public board's R1, 16 Dec 2026: .pbbn, .pbch).
// Presentation only: the checks, the sending, the skip and the stop are today's
// (useBusinessNote, useRecognitionChoice), and so is every word.

/** The board's icons (P.check, P.warn). Decoration. */
export const TICK = 'M5 12.5l4.5 4.5L19 7.5';
export const WARN =
  'M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z';

/** The board's back chevron (P.back). Decoration. */
export const BACK = 'M15 6l-6 6 6 6';

/**
 * "Back to <site>" after a developer's checkout (the public board's C4, C5, C6 and C8, owner 17 Dec
 * 2026): the registered return URL with `checkout_id`, as the API builds it. Only the host shows;
 * an address that isn't http or https renders nothing.
 */
export function ReturnBack({
  href,
  outline = false,
  className,
}: {
  href: string;
  outline?: boolean;
  className?: string;
}) {
  const safe = safeReturnHref(href);
  if (!safe) return null;
  return (
    <a
      className={`tpr-pill tpr-back${outline ? ' tpr-pill--ol' : ''}${
        className ? ` ${className}` : ''
      }`}
      href={safe}
      rel="noreferrer"
    >
      <Icon d={BACK} />
      Back to {returnHostOf(safe)}
    </a>
  );
}

export function Icon({ d }: { d: string }) {
  return (
    <svg
      className="tpr-i"
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path d={d} />
    </svg>
  );
}

/** After a paid tip made at a business: the optional note about the person, on paper. */
export function ReceiptNote({
  tipId,
  token,
  person,
  business,
}: {
  tipId: string;
  token: string;
  person: string;
  business: string;
}) {
  const id = useId();
  const note = useBusinessNote(tipId, token);
  if (note.skipped) return null;
  if (note.sent)
    return (
      <section
        className="tpr-paper tpr-bn tpr-bn--sent"
        role="region"
        aria-label="Your note"
      >
        <p className="tpr-sent" role="status">
          <Icon d={TICK} />
          Sent. Thank you.
        </p>
      </section>
    );
  const bodyDescribed = [
    `${id}-count`,
    note.bodyError ? `${id}-body-error` : null,
    `${id}-readers`,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <section
      className="tpr-paper tpr-bn"
      role="region"
      aria-labelledby={`${id}-title`}
    >
      <h2 id={`${id}-title`}>Thanks for tipping {person}</h2>
      <p>Want to say why? (optional)</p>
      <form onSubmit={(event) => void note.send(event)} noValidate>
        <fieldset
          aria-describedby={note.tagsError ? `${id}-tags-error` : undefined}
        >
          <legend>What stood out</legend>
          <div className="tpr-tags">
            {BUSINESS_NOTE_TAGS.map((tag) => (
              <button
                key={tag.id}
                type="button"
                aria-pressed={note.tags.includes(tag.id)}
                onClick={() => note.toggle(tag.id)}
              >
                {tag.label}
              </button>
            ))}
          </div>
          {note.tagsError && (
            <p className="tpr-err" id={`${id}-tags-error`} role="alert">
              {note.tagsError}
            </p>
          )}
        </fieldset>
        <div className="tpr-bn__words">
          <label htmlFor={`${id}-body`}>A few words (optional)</label>
          <textarea
            id={`${id}-body`}
            name="body"
            rows={3}
            value={note.body}
            aria-invalid={Boolean(note.bodyError)}
            aria-describedby={bodyDescribed}
            onChange={(event) => note.changeBody(event.target.value)}
          />
          {note.bodyError && (
            <p className="tpr-err" id={`${id}-body-error`} role="alert">
              {note.bodyError}
            </p>
          )}
          <p className="tpr-hint" id={`${id}-count`}>
            {note.count} of {BUSINESS_NOTE_LIMIT}
          </p>
          <p className="tpr-hint" id={`${id}-readers`}>
            {person} and {business} will read this. Please keep it kind.
          </p>
        </div>
        <div className="tpr-bn__row">
          <button
            type="submit"
            className="tpr-pill tpr-pill--pp"
            disabled={note.busy}
            aria-busy={note.busy}
          >
            Send note
          </button>
          <button type="button" className="tpr-glink" onClick={note.skip}>
            Skip
          </button>
        </div>
        <p className="tpr-err tpr-err--form" role="alert">
          {note.formError}
        </p>
      </form>
    </section>
  );
}

/** "Stop {name} recognising me", on the receipt of a recognised tip. */
export function ReceiptRecognition({
  tipId,
  token,
  handle,
  name,
}: {
  tipId: string;
  token: string;
  handle: string;
  /** The recipient's first name. */
  name: string;
}) {
  const { state, doneLine, stop } = useRecognitionChoice<HTMLParagraphElement>(
    tipId,
    token,
    handle,
  );
  if (state === 'done')
    return (
      <p
        role="status"
        tabIndex={-1}
        ref={doneLine}
        data-testid="recognition-stopped"
      >
        Done. {name} won’t see your tips grouped any more.
      </p>
    );
  return (
    <>
      <p>{name} can recognise you next time.</p>
      <button
        type="button"
        className="tpr-glink"
        aria-busy={state === 'pending' || undefined}
        aria-describedby={
          state === 'failed' ? `${tipId}-stop-error` : undefined
        }
        onClick={() => void stop()}
      >
        Stop {name} recognising me
      </button>
      {state === 'failed' && (
        <p className="tpr-err" id={`${tipId}-stop-error`} role="alert">
          We couldn’t stop it just now. Nothing changed. Please try again.
        </p>
      )}
    </>
  );
}
