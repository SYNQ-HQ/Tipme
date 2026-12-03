'use client';
import type { CSSProperties } from 'react';
import {
  STUDIO_STYLES,
  STUDIO_STYLE_IDS,
  accentValues,
  studioDeep,
  type PhotoAccentFailed,
  type PhotoAccentValues,
  type StudioAccentId,
  type StudioDocument,
  type StudioStyleId,
} from '@tipme/contracts';
import { needsInter } from '@/components/studio-styles/style-fonts';
import { ICONS, ProPill, RadioGroup } from './segmented';
import { styleCardLabel } from './style-tab-model';
import './cards.css';

/**
 * The style cards (§10.2; canvas "Choosing a style"): one per style in registry order, each a
 * schematic miniature (r14) of the style, set in the person's own name and the style's display
 * face, drawn in the current accent (each style's own while none is picked). Classic carries
 * DEFAULT; Pro styles carry PRO for Free. Every card can be chosen, on any plan (§12.4, overriding
 * the canvas's aria-disabled Pro cards): on Free a Pro style is a preview the editor doesn't save.
 * The selected card has a 2 px page + 4 px purple ring, a 22 px check badge and a 750 label.
 */
export function StyleCards({
  doc,
  plan,
  name,
  photoAccent,
  labelledBy,
  onChange,
  readOnly,
}: {
  doc: StudioDocument;
  plan: 'free' | 'pro';
  name: string;
  photoAccent: PhotoAccentValues | PhotoAccentFailed | null;
  labelledBy: string;
  onChange(style: StudioStyleId): void;
  readOnly: boolean;
}) {
  return (
    <RadioGroup
      labelledBy={labelledBy}
      items={STUDIO_STYLE_IDS.map((id) => ({
        value: id,
        key: id,
        label: styleCardLabel(id),
      }))}
      value={doc.style}
      onChange={onChange}
      readOnly={readOnly}
      className="pst-cards"
      itemClassName="pst-card"
      render={(item, checked) => {
        const id = item.value;
        const style = STUDIO_STYLES[id];
        return (
          <>
            <span className="pst-card__art">
              <Miniature
                styleId={id}
                name={name}
                vars={miniatureVars(
                  id,
                  doc.accent,
                  style.naturalMode,
                  photoAccent,
                )}
              />
              {id === 'classic' ? (
                <span className="pst-card__badge">
                  <span className="pst-pro pst-pro--default">DEFAULT</span>
                </span>
              ) : style.plan === 'pro' && plan !== 'pro' ? (
                <span className="pst-card__badge">
                  <ProPill />
                </span>
              ) : null}
              {checked && (
                <span className="pst-card__check">{ICONS.check(14)}</span>
              )}
            </span>
            <span className="pst-card__name">
              {style.name}
              {id === 'classic' && (
                <span className="pst-card__plan"> · Free</span>
              )}
            </span>
          </>
        );
      }}
    />
  );
}

type Vars = CSSProperties & Record<`--${string}`, string>;

/**
 * A miniature's accent colours for `mode`: the fill, its label and text, and Creator's Tip "deep"
 * fill (the accent's light pair, Ink's dark one on dark). The style cards draw each style in its
 * natural mode; a template card in the template's own mode (templates design §10.1).
 */
export function miniatureVars(
  styleId: StudioStyleId,
  accent: StudioAccentId | null,
  mode: 'light' | 'dark',
  photoAccent: PhotoAccentValues | PhotoAccentFailed | null,
): Vars {
  const acc = accentValues(styleId, accent, mode, photoAccent);
  const deep =
    styleId === 'creator'
      ? studioDeep(
          accentValues(styleId, accent, 'light', photoAccent),
          accentValues(styleId, accent, 'dark', photoAccent),
          mode,
        )
      : null;
  return {
    '--m-acc': acc.fill,
    '--m-acc-label': acc.label,
    '--m-acc-text': acc.text,
    ...(deep && { '--m-deep': deep.fill, '--m-deep-label': deep.label }),
  };
}

/**
 * The canvas's schematic of each style, 120 × 200 drawn at 104 wide. Decorative (aria-hidden): the
 * card's visible name and its radio label say what it is, so its tiny parts are never read as text.
 * Every style has its own branch; a new id fails the type check instead of borrowing a drawing.
 * `mode` draws Creator or Professional in its other mode (a template's, cards.css); left out, the
 * style's natural one.
 */
export function Miniature({
  styleId,
  name,
  vars,
  mode,
}: {
  styleId: StudioStyleId;
  name: string;
  vars: Vars;
  mode?: 'light' | 'dark';
}) {
  const shown = (
    <span
      className="pst-mini__name"
      data-inter={needsInter(styleId, name) || undefined}
    >
      {name}
    </span>
  );
  const bars = (...widths: number[]) =>
    widths.map((w, i) => (
      <span key={i} className="pst-mini__bar" style={{ width: w }} />
    ));
  const chips = (n = 4) => (
    <span className="pst-mini__chips">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} data-on={i === 1 || undefined} />
      ))}
    </span>
  );
  const avatar = <span className="pst-mini__avatar" />;
  const icons = (
    <span className="pst-mini__icons">
      <span />
      <span />
      <span />
      <span />
    </span>
  );
  return (
    <span
      className="pst-mini"
      data-mini={styleId}
      data-mode={mode}
      style={vars}
      aria-hidden
    >
      {styleId === 'classic' ? (
        <>
          <span className="pst-mini__top">
            <span />
            <span />
          </span>
          <span className="pst-mini__cover" />
          <span className="pst-mini__id">
            {avatar}
            {shown}
            {bars(64)}
            <span className="pst-mini__links">
              <span />
              <span />
              <span />
            </span>
          </span>
          <span className="pst-mini__card">
            <span className="pst-mini__title" />
            {chips(3)}
            <span className="pst-mini__field" />
            <span className="pst-mini__button" />
          </span>
        </>
      ) : styleId === 'clear' ? (
        <>
          <span className="pst-mini__cover" />
          <span className="pst-mini__id">
            {avatar}
            {shown}
            {bars(70, 56)}
          </span>
          <span className="pst-mini__track">
            <span />
          </span>
          <span className="pst-mini__button" />
          <span className="pst-mini__card" />
        </>
      ) : styleId === 'journal' ? (
        <span className="pst-mini__pad">
          <span className="pst-mini__mast">
            {bars(40)}
            {avatar}
          </span>
          {shown}
          {bars(96, 80)}
          {chips()}
          <span className="pst-mini__button" />
          <span className="pst-mini__quote">
            “Every song started as a voice note…”
          </span>
          <span className="pst-mini__rule" />
          <span className="pst-mini__rule" />
        </span>
      ) : styleId === 'stage' ? (
        <>
          <span className="pst-mini__cover">{shown}</span>
          <span className="pst-mini__pad">
            {chips()}
            <span className="pst-mini__button" />
            <span className="pst-mini__card" />
            <span className="pst-mini__card" />
          </span>
        </>
      ) : styleId === 'signboard' ? (
        <>
          <span className="pst-mini__band">{shown}</span>
          <span className="pst-mini__pad">
            {avatar}
            {bars(90, 70)}
            {chips()}
            <span className="pst-mini__button" />
            <span className="pst-mini__card" />
            <span className="pst-mini__card" />
          </span>
        </>
      ) : styleId === 'sprint' ? (
        <>
          <span className="pst-mini__cover" />
          <span className="pst-mini__pad">
            {shown}
            {chips()}
            <span className="pst-mini__button" />
            <span className="pst-mini__row">{bars(60)}</span>
            <span className="pst-mini__row">{bars(60)}</span>
            <span className="pst-mini__row">{bars(60)}</span>
          </span>
        </>
      ) : styleId === 'tiles' ? (
        <span className="pst-mini__pad">
          <span className="pst-mini__head">
            {avatar}
            {shown}
          </span>
          <span className="pst-mini__grid">
            <span className="pst-mini__tip">
              {chips()}
              <span className="pst-mini__button" />
            </span>
            <span className="pst-mini__tile">
              <span />
            </span>
            <span className="pst-mini__tile">
              <span />
            </span>
            <span className="pst-mini__photo" />
          </span>
        </span>
      ) : styleId === 'linen' ? (
        <>
          <span className="pst-mini__frame">
            <span className="pst-mini__cover" />
          </span>
          <span className="pst-mini__pad">
            {shown}
            {bars(90)}
            <span className="pst-mini__card">
              {chips()}
              <span className="pst-mini__button" />
            </span>
            <span className="pst-mini__pair">
              <span />
              <span />
            </span>
          </span>
        </>
      ) : styleId === 'horizon' ? (
        <>
          <span className="pst-mini__cover">
            <span className="pst-mini__over">
              {shown}
              <span className="pst-mini__button" />
              <span className="pst-mini__glass" />
            </span>
          </span>
          <span className="pst-mini__pad">
            {chips()}
            <span className="pst-mini__card" />
          </span>
        </>
      ) : styleId === 'creator' ? (
        // Creator (addendum §7.1): dark, the photo band, the avatar overlapping its foot, the icon
        // row, the deep two-line Tip and the link rows.
        <>
          <span className="pst-mini__cover" />
          <span className="pst-mini__pad">
            {avatar}
            {shown}
            {bars(64)}
            {icons}
            <span className="pst-mini__deep">
              <span className="pst-mini__line" />
              <span className="pst-mini__line" />
            </span>
            <span className="pst-mini__row" />
            <span className="pst-mini__row" />
          </span>
        </>
      ) : styleId === 'professional' ? (
        // Professional (addendum §7.2): the photo band and a card rising over it with the identity,
        // the icon row, the link rows and the dark pill.
        <>
          <span className="pst-mini__cover" />
          <span className="pst-mini__rise">
            {avatar}
            {shown}
            {bars(52)}
            {icons}
            <span className="pst-mini__row" />
            <span className="pst-mini__row" />
            <span className="pst-mini__pill" />
          </span>
        </>
      ) : (
        unknownStyle(styleId)
      )}
    </span>
  );
}

function unknownStyle(id: never): never {
  throw new Error(`No miniature for style ${String(id)}`);
}
