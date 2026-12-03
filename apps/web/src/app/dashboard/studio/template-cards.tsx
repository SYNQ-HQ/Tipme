'use client';
import { useId, type ReactNode } from 'react';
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
 * check; in forced colours a 2 px Highlight outline (cards.css). Exported for the welcome flow's
 * "What best describes you?" (ruling P-5), which shows the six without "No template".
 *
 * `value` is the template the page shows, null for "No template"; undefined checks nothing (a
 * template hidden on another style: tapping it applies it again).
 */
export function TemplateCards({
  doc,
  plan,
  name,
  photoAccent,
  labelledBy,
  value,
  onChange,
  readOnly = false,
  withNone = true,
}: {
  doc: StudioDocument;
  plan: 'free' | 'pro';
  /** The person's display name, which every miniature is set in. */
  name: string;
  photoAccent: PhotoAccentValues | PhotoAccentFailed | null;
  labelledBy: string;
  value: StudioTemplateId | null | undefined;
  onChange(id: StudioTemplateId | null): void;
  readOnly?: boolean;
  withNone?: boolean;
}) {
  const id = useId();
  const group = `${id}-template`;
  const style = STUDIO_STYLES[doc.style];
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
          onChange={() => {
            if (!readOnly) onChange(template);
          }}
        />
        <span className="pst-tcard__art">
          {art}
          {pro && (
            <span className="pst-card__badge">
              <ProPill />
            </span>
          )}
          {checked && (
            <span className="pst-card__check">{ICONS.check(14)}</span>
          )}
        </span>
        <span id={`${id}-${key}-name`} className="pst-tcard__name">
          {title}
        </span>
        {description && (
          <span id={`${id}-${key}-line`} className="pst-tcard__line">
            {description}
          </span>
        )}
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
      {withNone &&
        card(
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
          <Miniature
            styleId={t.style}
            name={name}
            mode={t.mode}
            vars={miniatureVars(t.style, t.accent, t.mode, null)}
          />,
          t.name,
          t.description,
          plan !== 'pro',
        ),
      )}
    </div>
  );
}
