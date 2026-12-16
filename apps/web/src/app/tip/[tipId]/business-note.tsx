'use client';
import { useId } from 'react';
import { BUSINESS_NOTE_LIMIT, BUSINESS_NOTE_TAGS } from '@tipme/contracts';
import { Button, StateLine, Surface, TextareaField } from '@tipme/ui';
import { useBusinessNote } from './use-business-note';

export { noteSkipKey } from './use-business-note';

/**
 * PR B5, board screen 3: after a paid tip made at a business, an optional note about the person,
 * with one-tap positive tags and a few words. The receipt above never waits on it, and skipping
 * it is one tap. There are no ratings and nothing negative to choose.
 */
export function BusinessNote({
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
      <Surface
        material="paper"
        className="business-note business-note--sent"
        role="region"
        aria-label="Your note"
      >
        <StateLine tone="status">Sent. Thank you.</StateLine>
      </Surface>
    );

  return (
    <Surface
      material="paper"
      className="business-note"
      role="region"
      aria-labelledby={`${id}-title`}
    >
      <h2 id={`${id}-title`}>Thanks for tipping {person}</h2>
      <p className="business-note__ask">Want to say why? (optional)</p>
      <form onSubmit={(event) => void send(event)} noValidate>
        <fieldset
          className="business-note__tags"
          aria-describedby={tagsError ? `${id}-tags-error` : undefined}
        >
          <legend>What stood out</legend>
          <div className="business-note__tag-row">
            {BUSINESS_NOTE_TAGS.map((tag) => (
              <button
                key={tag.id}
                type="button"
                className="business-note__tag"
                aria-pressed={tags.includes(tag.id)}
                onClick={() => toggle(tag.id)}
              >
                {tag.label}
              </button>
            ))}
          </div>
          {tagsError && (
            <p className="tm-field-error" id={`${id}-tags-error`} role="alert">
              {tagsError}
            </p>
          )}
        </fieldset>
        <TextareaField
          id={`${id}-body`}
          name="body"
          label="A few words (optional)"
          hint={`${count} of ${BUSINESS_NOTE_LIMIT}`}
          value={body}
          error={bodyError}
          onChange={(event) => changeBody(event.target.value)}
          aria-describedby={`${id}-readers`}
        />
        <p className="tm-hint" id={`${id}-readers`}>
          {person} and {business} will read this. Please keep it kind.
        </p>
        <div className="business-note__actions">
          <Button type="submit" disabled={busy} aria-busy={busy}>
            Send note
          </Button>
          <Button variant="quiet" onClick={skip}>
            Skip
          </Button>
        </div>
        <StateLine tone="error">{formError}</StateLine>
      </form>
    </Surface>
  );
}
