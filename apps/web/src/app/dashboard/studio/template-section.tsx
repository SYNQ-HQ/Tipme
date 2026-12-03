'use client';
import Link from 'next/link';
import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import {
  TEMPLATE_COPY,
  type LinkLabelId,
  type PhotoAccentFailed,
  type PhotoAccentValues,
  type SocialLink,
  type StudioDocument,
  type StudioTemplateId,
} from '@tipme/contracts';
import { TemplateCards, type TemplateChoiceVia } from './template-cards';
import {
  TEMPLATE_UI,
  hiddenTemplateLine,
  linkRowChoices,
  shownTemplate,
  suggestedEmptyRows,
  tipChoices,
  withLinkLabel,
  withTipLabel,
} from './template-model';

/**
 * "Add link" (§10.1, builder's call): the links editor in Settings, where links are added, ordered
 * and removed, and saved live as always. Studio doesn't duplicate it. Back in Studio the new link's
 * row offers the template's label in one tap.
 */
export const ADD_LINK = '/dashboard/settings#links';

/** "Use 'Listen on Spotify'" (named apart: a call to `….use` reads as a React hook to the linter). */
const suggestionWords = TEMPLATE_UI.use;

/**
 * The Templates section (templates design §10.1; plan Task 8), at the top of the Style tab: the
 * template cards, then, on Pro with a template the page shows, the Tip wording and each visible
 * link's words, then the template's suggested rows that have no link yet. Applying a card moves
 * focus to the status line ("Musician applied. Undo", §13). While the template is hidden on another
 * style, its wording and rows are hidden too, and a line says where they show (§9.3). Free can
 * preview a template; its pickers are hidden (§9.4).
 */
export function TemplateSection({
  draft,
  plan,
  previewing,
  name,
  photoAccent,
  links,
  readOnly,
  applied,
  notice,
  onApply,
  onUpdate,
  onUndo,
  onMount,
}: {
  draft: StudioDocument;
  plan: 'free' | 'pro';
  /** A Free preview of a Pro style (§12.4): nothing is saved, so nothing is offered to choose. */
  previewing: boolean;
  name: string;
  photoAccent: PhotoAccentValues | PhotoAccentFailed | null;
  /** The links the page shows (contracts `visibleLinks`), in saved order (§10.1). */
  links: readonly SocialLink[];
  readOnly: boolean;
  /** The template just applied, while that application is the last change (the status line). */
  applied: StudioTemplateId | null;
  /** "2 link labels go back to the site's own words.", or a changed link's notice. */
  notice: string | null;
  onApply(id: StudioTemplateId | null): void;
  /** A change made from the latest draft (the hook's `update`). */
  onUpdate(fn: (doc: StudioDocument) => StudioDocument): void;
  onUndo(): void;
  /** Once, when the section mounts: the preview preloads the templates' two style sheets (§13). */
  onMount?(): void;
}) {
  const id = useId();
  const groupRef = useRef<HTMLDivElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  const shown = shownTemplate(draft);
  const hidden = hiddenTemplateLine(draft);
  const pickers = plan === 'pro' && !previewing && shown !== null;
  const tips = pickers ? tipChoices(draft) : [];
  const rows = pickers ? linkRowChoices(draft, links) : [];
  const empty = pickers ? suggestedEmptyRows(draft, links) : [];
  const appliedShown = applied !== null && shown?.id === applied;

  // Set by a tap, Space or Enter; an arrow key leaves focus on the card it moved to (T8-I3).
  const focusLine = useRef(false);
  const mounted = useRef(onMount);
  useEffect(() => {
    mounted.current?.();
  }, []);

  // §13: after a tap, Space or Enter applies a card, focus moves to the status line, in the commit
  // that draws it. After an arrow key it stays on the card, and the status region still speaks.
  useLayoutEffect(() => {
    if (!appliedShown || !focusLine.current) return;
    focusLine.current = false;
    statusRef.current?.focus({ preventScroll: true });
  }, [appliedShown, applied]);

  const choose = (
    template: StudioTemplateId | null,
    via: TemplateChoiceVia,
  ) => {
    focusLine.current = via === 'press' && template !== null;
    onApply(template);
  };

  const undo = () => {
    onUndo();
    // The line goes with the step: focus goes back to the card now checked (a selector list would
    // return "No template", the first input, whatever is checked), else the first card.
    requestAnimationFrame(() => {
      const group = groupRef.current;
      const card =
        group?.querySelector<HTMLInputElement>('input:checked') ??
        group?.querySelector<HTMLInputElement>('input');
      card?.focus({ preventScroll: true });
    });
  };

  return (
    <section className="pst-section pst-tpl" aria-labelledby={`${id}-head`}>
      <div className="pst-section__head">
        <h2 id={`${id}-head`}>{TEMPLATE_UI.heading}</h2>
      </div>
      <div ref={groupRef} className="pst-tpl__cards">
        <TemplateCards
          doc={draft}
          plan={plan}
          name={name}
          photoAccent={photoAccent}
          labelledBy={`${id}-head`}
          value={shown ? shown.id : draft.template ? undefined : null}
          readOnly={readOnly}
          onChange={choose}
        />
      </div>
      <p className="pst-note">{TEMPLATE_UI.keeps}</p>
      <div className="pst-tpl__status" role="status">
        {appliedShown && (
          <p ref={statusRef} tabIndex={-1} className="pst-tpl__applied">
            {TEMPLATE_UI.appliedSaid(TEMPLATE_COPY.name[applied])}{' '}
            <button
              type="button"
              className="pst-tpl__undo"
              aria-disabled={readOnly || undefined}
              onClick={() => {
                if (!readOnly) undo();
              }}
            >
              {TEMPLATE_UI.undo}
            </button>
          </p>
        )}
        {notice && <p className="pst-note pst-note--notice">{notice}</p>}
      </div>
      {hidden && <p className="pst-note pst-note--notice">{hidden}</p>}

      {tips.length > 0 && (
        <div className="pst-tpl__block">
          <h3 id={`${id}-tip`} className="pst-section__title">
            {TEMPLATE_UI.tipHeading}
          </h3>
          <div
            role="radiogroup"
            aria-labelledby={`${id}-tip`}
            className="pst-tpl__tips"
          >
            {tips.map((tip) => (
              <label
                key={tip.value}
                className="pst-tpl__tip"
                data-checked={tip.chosen || undefined}
              >
                <input
                  type="radio"
                  name={`${id}-tip`}
                  value={tip.value}
                  checked={tip.chosen}
                  aria-disabled={readOnly || undefined}
                  onChange={() => {
                    if (!readOnly)
                      onUpdate((doc) => withTipLabel(doc, tip.value));
                  }}
                />
                <span>{tip.text}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {(rows.length > 0 || empty.length > 0) && (
        <div className="pst-tpl__block">
          <h3 id={`${id}-rows`} className="pst-section__title">
            {TEMPLATE_UI.rowsHeading}
          </h3>
          <ul className="pst-tpl__rows" aria-labelledby={`${id}-rows`}>
            {rows.map((row, i) => (
              <li key={row.url} className="pst-tpl__row">
                <label htmlFor={`${id}-row-${i}`} className="pst-tpl__row-name">
                  {row.selectName}
                </label>
                <select
                  id={`${id}-row-${i}`}
                  className="pst-tpl__select"
                  value={row.chosen ?? ''}
                  disabled={readOnly}
                  onChange={(event) => {
                    const label = (event.target.value ||
                      null) as LinkLabelId | null;
                    onUpdate((doc) => withLinkLabel(doc, row.url, label));
                  }}
                >
                  {row.options.map((option) => (
                    <option key={option.value ?? ''} value={option.value ?? ''}>
                      {option.text}
                    </option>
                  ))}
                </select>
                {row.suggestion && (
                  <button
                    type="button"
                    className="pst-tpl__use"
                    aria-disabled={readOnly || undefined}
                    onClick={() => {
                      const label = row.suggestion;
                      if (!readOnly && label)
                        onUpdate((doc) => withLinkLabel(doc, row.url, label));
                    }}
                  >
                    {suggestionWords(TEMPLATE_COPY.link[row.suggestion])}
                  </button>
                )}
              </li>
            ))}
            {empty.map((label) => (
              <li key={label} className="pst-tpl__row pst-tpl__row--empty">
                <span id={`${id}-empty-${label}`}>
                  {TEMPLATE_UI.addYourLink(TEMPLATE_COPY.link[label])}
                </span>
                <Link
                  href={ADD_LINK}
                  className="pst-tpl__add"
                  aria-describedby={`${id}-empty-${label}`}
                >
                  {TEMPLATE_UI.addLink}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
