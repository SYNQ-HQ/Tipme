'use client';
import { useId, useRef, type ReactNode } from 'react';
import {
  STUDIO_STYLES,
  type PhotoAccentFailed,
  type PhotoAccentValues,
  type StudioDocument,
  type StudioTemplateId,
} from '@tipme/contracts';
import { ICONS, ProPill } from './segmented';
import { Miniature, miniatureVars } from './style-cards';
import { TEMPLATE_UI, templateCards } from './template-model';
import './cards.css';

/**
 * The template cards (templates design §10.1): a radio group of native radios, "No template" first,
 * then each template's miniature (its style drawn in its accent and mode), name and one line. On a
 * phone they scroll sideways with snap; on a desktop they sit three to a row. Every card is the
 * same height. Choosing one applies it at once. The selected card has the style cards' ring and
 * check; in forced colours a 2 px Highlight outline (cards.css). The welcome flow's "What best
 * describes you?" draws the same cards as links (template-link-cards.tsx).
 *
 * `value` is the template the page shows, null for "No template"; undefined checks nothing (a
 * template hidden on another style: tapping it applies it again).
 *
 * `onChange`'s `via` says how the card was chosen (ruling T8-I3, WCAG 3.2.2): 'arrow' when an arrow
 * key moved the check, as a native radio does (focus stays in the group); 'press' for a pointer
 * tap, Space or Enter (the section then moves focus to its status line).
 */
export type TemplateChoiceVia = 'arrow' | 'press';

/**
 * One card's drawing, shared by the radio cards and the link cards: the miniature with the PRO pill
 * (and the check when chosen), then the name and the one line.
 */
export function CardBody({
  art,
  pro,
  checked = false,
  title,
  description,
  nameId,
  lineId,
  artHidden = false,
}: {
  art: ReactNode;
  pro: boolean;
  checked?: boolean;
  title: string;
  description: string | null;
  nameId?: string;
  lineId?: string;
  /** The drawing says nothing a link's name needs (the person's name, a PRO pill drawn small). */
  artHidden?: boolean;
}) {
  return (
    <>
      <span className="pst-tcard__art" aria-hidden={artHidden || undefined}>
        {art}
        {pro && (
          <span className="pst-card__badge">
            <ProPill />
          </span>
        )}
        {checked && <span className="pst-card__check">{ICONS.check(14)}</span>}
      </span>
      <span id={nameId} className="pst-tcard__name">
        {title}
      </span>
      {description && (
        <span id={lineId} className="pst-tcard__line">
          {description}
        </span>
      )}
    </>
  );
}

/** A template's miniature: its own style, drawn in its accent and mode. */
export const templateArt = (
  t: ReturnType<typeof templateCards>[number],
  name: string,
) => (
  <Miniature
    styleId={t.style}
    name={name}
    mode={t.mode}
    vars={miniatureVars(t.style, t.accent, t.mode, null)}
  />
);

const ARROWS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export function TemplateCards({
  doc,
  plan,
  name,
  photoAccent,
  labelledBy,
  value,
  onChange,
  readOnly = false,
}: {
  doc: StudioDocument;
  plan: 'free' | 'pro';
  /** The person's display name, which every miniature is set in. */
  name: string;
  photoAccent: PhotoAccentValues | PhotoAccentFailed | null;
  labelledBy: string;
  value: StudioTemplateId | null | undefined;
  onChange(id: StudioTemplateId | null, via: TemplateChoiceVia): void;
  readOnly?: boolean;
}) {
  const id = useId();
  const group = `${id}-template`;
  const style = STUDIO_STYLES[doc.style];
  // An arrow key moves the check on keydown and the browser fires `change` on the next card; the
  // key's own keydown marks that change as an arrow's. Any other key or a pointer clears the mark.
  const arrowed = useRef(false);
  const card = (
    key: string,
    template: StudioTemplateId | null,
    art: ReactNode,
    title: string,
    description: string | null,
    pro: boolean,
  ) => {
    const checked = value === template;
    return (
      <label
        key={key}
        className="pst-tcard"
        data-checked={checked || undefined}
      >
        <input
          type="radio"
          className="pst-tcard__input"
          name={group}
          value={key}
          checked={checked}
          aria-labelledby={`${id}-${key}-name`}
          aria-describedby={description ? `${id}-${key}-line` : undefined}
          aria-disabled={readOnly || undefined}
          onKeyDown={(event) => {
            arrowed.current = ARROWS.has(event.key);
            // A native radio ignores Enter; here it chooses the card, as Space does.
            if (event.key === 'Enter') {
              event.preventDefault();
              if (!readOnly && !checked) onChange(template, 'press');
            }
          }}
          onPointerDown={() => {
            arrowed.current = false;
          }}
          onChange={() => {
            const via = arrowed.current ? 'arrow' : 'press';
            arrowed.current = false;
            if (!readOnly) onChange(template, via);
          }}
        />
        <CardBody
          art={art}
          pro={pro}
          checked={checked}
          title={title}
          description={description}
          nameId={`${id}-${key}-name`}
          lineId={`${id}-${key}-line`}
        />
      </label>
    );
  };
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      className="pst-tcards"
      // A strip that scrolls sideways on a phone by design (the design probes skip its inside).
      data-strip=""
    >
      {card(
        'none',
        null,
        // "No template" keeps the page's look: its own style, drawn as the style card draws it.
        <Miniature
          styleId={doc.style}
          name={name}
          vars={miniatureVars(
            doc.style,
            doc.accent,
            style.naturalMode,
            photoAccent,
          )}
        />,
        TEMPLATE_UI.none,
        null,
        false,
      )}
      {templateCards().map((t) =>
        card(
          t.id,
          t.id,
          templateArt(t, name),
          t.name,
          t.description,
          plan !== 'pro',
        ),
      )}
    </div>
  );
}
