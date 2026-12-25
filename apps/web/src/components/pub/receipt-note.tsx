'use client';
import { useId } from 'react';
import { BUSINESS_NOTE_LIMIT, BUSINESS_NOTE_TAGS } from '@tipme/contracts';
import { useBusinessNote } from '@/app/tip/[tipId]/use-business-note';
import { useRecognitionChoice } from '@/app/tip/[tipId]/use-recognition-choice';
import { Heart } from '@/components/dashboard-redesign/heart';
import { PubButton } from './pub-parts';

// The redesigned receipt's note and choices. The checks, the sending, the skip and the stop are
// today's (useBusinessNote, useRecognitionChoice).

/** After a paid tip made at a business: a note about the person, for whoever wants to. */
export function ReceiptNoteForm({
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
  const {
    tags,
    body,
    busy,
    sent,
    skipped,
    count,
    tagsError,
    bodyError,
    formError,
    toggle,
    skip,
    send,
    changeBody,
  } = useBusinessNote(tipId, token);
  if (skipped) return null;
  if (sent)
    return (
      <section className="pub-card pub-sent" role="status">
        <Heart mood="glad" />
        <h2>Note sent</h2>
      </section>
    );
  return (
    <form
      className="pub-card"
      aria-labelledby={`${id}-title`}
      onSubmit={(event) => void send(event)}
      noValidate
    >
      <h2 id={`${id}-title`}>Say what stood out</h2>
      <p className="pub-lede">
        Only if you want to. {person} and {business} will read it.
      </p>
      <div
        className="pub-tags"
        role="group"
        aria-label="What stood out"
        aria-describedby={tagsError ? `${id}-tags` : undefined}
      >
        {BUSINESS_NOTE_TAGS.map((tag) => (
          <button
            key={tag.id}
            type="button"
            aria-pressed={tags.includes(tag.id)}
            onClick={() => toggle(tag.id)}
          >
            {tag.label}
          </button>
        ))}
      </div>
      {tagsError && (
        <p className="tm-field-error" id={`${id}-tags`} role="alert">
          {tagsError}
        </p>
      )}
      <div className="tm-field">
        <label htmlFor={`${id}-body`}>A few words</label>
        <textarea
          id={`${id}-body`}
          name="body"
          className="tm-input"
          rows={3}
          value={body}
          aria-invalid={bodyError ? true : undefined}
          aria-describedby={`${id}-hint`}
          onChange={(event) => changeBody(event.target.value)}
        />
        {bodyError ? (
          <p className="tm-field-error" id={`${id}-hint`} role="alert">
            {bodyError}
          </p>
        ) : (
          count > 0 && (
            <p className="tm-hint" id={`${id}-hint`}>
              {count} of {BUSINESS_NOTE_LIMIT}
            </p>
          )
        )}
      </div>
      {formError && (
        <p className="tm-field-error" role="alert">
          {formError}
        </p>
      )}
      <div className="pub-pair">
        <PubButton kind="go" type="submit" busy={busy}>
          Send note
        </PubButton>
        <PubButton onClick={skip}>Skip</PubButton>
      </div>
    </form>
  );
}

/** "Stop {name} recognising me", on the receipt of a recognised tip. */
export function ReceiptStop({
  tipId,
  token,
  handle,
  name,
}: {
  tipId: string;
  token: string;
  handle: string;
  name: string;
}) {
  const { state, doneLine, stop } = useRecognitionChoice<HTMLParagraphElement>(
    tipId,
    token,
    handle,
  );
  if (state === 'done')
    return (
      <p role="status" tabIndex={-1} ref={doneLine}>
        {name} won’t see your tips together any more.
      </p>
    );
  return (
    <>
      <p>{name} can recognise you next time.</p>
      <button
        type="button"
        className="pub-link"
        aria-busy={state === 'pending' || undefined}
        aria-describedby={state === 'failed' ? `${tipId}-stop` : undefined}
        onClick={() => void stop()}
      >
        Stop {name} recognising me
      </button>
      {state === 'failed' && (
        <p className="tm-field-error" id={`${tipId}-stop`} role="alert">
          We couldn’t stop it just now. Nothing changed. Please try again.
        </p>
      )}
    </>
  );
}
