'use client';
import Link from 'next/link';
import { useId, useRef, type ReactNode } from 'react';
import type {
  PhotoAccentFailed,
  PhotoAccentValues,
  StudioCheckResult,
  StudioCoverType,
  StudioDocument,
  StudioMode,
} from '@tipme/contracts';
import { AccentSwatches } from './accent-swatches';
import { StudioCoverPicker, type CoverPickerProps } from './cover-picker';
import { ICONS, ProPill, Segmented } from './segmented';
import { StarterCard, useDoublePressGuard } from './starter-card';
import { StyleCards } from './style-cards';
import {
  MODE_LABEL,
  accentHeading,
  accentNote,
  coverChoices,
  coverNeedsFraming,
  proBanner,
  selectedAccent,
  styleHeading,
  withAccent,
  withCover,
  withMode,
  withStyle,
} from './style-tab-model';

/**
 * The starter offer's words (`starterOffer`: the style's, or the shown template's "Add the
 * Musician blocks" and its count) and what its two buttons do (the editor holds "No thanks").
 */
export interface Starter {
  title: string;
  count: number;
  onStart(): void;
  onDismiss(): void;
}

const MODES: readonly StudioMode[] = ['light', 'dark', 'auto'];

/**
 * The Style tab (styles spec §10; canvas "Choosing a style", phone Free, phone Pro, desktop Pro):
 * the live preview on a phone, then Style, Accent, Appearance, Cover and the way to the block
 * order, 28 px apart. Each choice is a real radio group. Switching style keeps what the new style
 * can use (style-tab-model). The editor's chrome keeps the dashboard's Manrope.
 */
export function StyleTab({
  draft,
  plan,
  name,
  hasAvatar,
  photoAccent,
  check,
  preview,
  onChange,
  onBlocks,
  readOnly,
  cardsId,
  coverChoice,
  onCoverChoice,
  coverFraming = null,
  starter,
  templates,
  cover,
  onCoverPhoto,
}: {
  draft: StudioDocument;
  plan: 'free' | 'pro';
  /** The person's display name, which every card is set in. */
  name: string;
  hasAvatar: boolean;
  photoAccent: PhotoAccentValues | PhotoAccentFailed | null;
  check: StudioCheckResult;
  /** On a phone, the live preview at the top of the tab (on a desktop it sits beside the panel). */
  preview?: ReactNode;
  onChange(next: StudioDocument): void;
  /** "Block order": opens the Blocks tab. */
  onBlocks(): void;
  readOnly: boolean;
  /** The style cards' heading id, which the check's "Choose a free style" moves focus to. */
  cardsId: string;
  /** The person's last explicit cover choice, kept by the editor outside the document. */
  coverChoice: StudioCoverType;
  onCoverChoice(cover: StudioCoverType): void;
  /** How the cover Publish would show was framed for phones, for the framing nudge (addendum A6). */
  coverFraming?: 'framed' | 'automatic' | null;
  /** "Start with this layout", when the editor offers it (addendum §7.6). */
  starter?: Starter | null;
  /** The Templates section (templates design §10.1), at the top of the tab, under the preview. */
  templates?: ReactNode;
  /**
   * The cover photo (spec 2026-12-07-studio-cover-upload §4.4): the picker under Your cover, its
   * draft and its writes. Without it the Cover section is the choice alone.
   */
  cover?: CoverPickerProps;
  /**
   * "Change your cover photo", at the top of the tab: the editor's way to the cover picker (the
   * Check's "Show me" path), which selects Your cover, scrolls to the picker and opens its file
   * chooser inside the same press. Without it there is no such button.
   */
  onCoverPhoto?(): void;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const guard = useDoublePressGuard();
  /** After the offer goes, focus stays in the tab: on the chosen card, just above it. */
  const backToCards = () =>
    root.current
      ?.querySelector<HTMLElement>(
        `[aria-labelledby="${cardsId}"] [role="radio"][tabindex="0"]`,
      )
      ?.focus();
  const note = accentNote(draft, { plan, hasAvatar, photoAccent });
  // The design check's notice for Stage and Horizon on a cover that isn't a photo (§5.5).
  const coverNotice = check.notices.find((n) => n.rule === 'cover-photo');
  return (
    <div ref={root} className="pst-style" onClickCapture={guard.onClickCapture}>
      {preview}
      {/* The way to the cover photo, at the top of the tab (owner, 5 Dec 2026: the Cover section is
          far down, below the templates). It points inward now (final review I1, 7 Dec): the
          picker here, not Settings. Free and Pro alike (photo covers are free); not read-only,
          where the picker can't be reached; aria-disabled while a cover write is on its way. */}
      {onCoverPhoto && !readOnly && (
        <p className="pst-note">
          <button
            type="button"
            className="pst-note__action"
            aria-disabled={cover?.busy || undefined}
            onClick={() => {
              if (!cover?.busy) onCoverPhoto();
            }}
          >
            Change your cover photo
          </button>
        </p>
      )}
      {templates}
      <section className="pst-section" aria-labelledby={cardsId}>
        <div className="pst-section__head">
          <h2 id={cardsId}>Style</h2>
          <span>{styleHeading(plan)}</span>
        </div>
        <StyleCards
          doc={draft}
          plan={plan}
          name={name}
          photoAccent={photoAccent}
          labelledBy={cardsId}
          readOnly={readOnly}
          onChange={(style) => onChange(withStyle(draft, style, coverChoice))}
        />
        {starter && (
          <StarterCard
            title={starter.title}
            count={starter.count}
            onStart={() => {
              guard.arm();
              backToCards();
              starter.onStart();
            }}
            onDismiss={() => {
              guard.arm();
              backToCards();
              starter.onDismiss();
            }}
          />
        )}
        {plan !== 'pro' && (
          <Link className="pst-banner" href="/pro">
            <ProPill large />
            <span className="sr-only"> · </span>
            <span className="pst-banner__words">{proBanner()}</span>
            {ICONS.chevron}
          </Link>
        )}
      </section>

      <section className="pst-section" aria-labelledby={`${id}-accent`}>
        <div className="pst-section__head">
          <h2 id={`${id}-accent`}>Accent</h2>
          <span>{accentHeading(draft)}</span>
        </div>
        <AccentSwatches
          styleId={draft.style}
          value={selectedAccent(draft)}
          plan={plan}
          hasAvatar={hasAvatar}
          labelledBy={`${id}-accent`}
          noteId={`${id}-accent-note`}
          readOnly={readOnly}
          onChange={(accent) => onChange(withAccent(draft, accent))}
        />
        {note && (
          <p id={`${id}-accent-note`} className="pst-note">
            {note}
          </p>
        )}
      </section>

      <section className="pst-section" aria-labelledby={`${id}-mode`}>
        <div className="pst-section__head">
          <h2 id={`${id}-mode`}>Appearance</h2>
        </div>
        <Segmented
          labelledBy={`${id}-mode`}
          options={MODES.map((m) => ({
            value: m,
            label: MODE_LABEL[m],
            icon: ICONS[m],
          }))}
          value={draft.mode}
          readOnly={readOnly}
          onChange={(mode) => onChange(withMode(draft, mode))}
        />
        <p className="pst-note">Auto follows each visitor’s phone setting.</p>
      </section>

      <section className="pst-section" aria-labelledby={`${id}-cover`}>
        <div className="pst-section__head">
          <h2 id={`${id}-cover`}>Cover</h2>
        </div>
        <Segmented
          labelledBy={`${id}-cover`}
          options={coverChoices(draft.style).map((c) => ({
            ...c,
            icon: ICONS[c.value],
          }))}
          value={draft.cover}
          readOnly={readOnly}
          onChange={(cover) => {
            onCoverChoice(cover);
            onChange(withCover(draft, cover));
          }}
        />
        {cover && draft.cover === 'yours' && (
          <StudioCoverPicker
            {...cover}
            nudge={coverNeedsFraming(draft, coverFraming)}
            readOnly={readOnly}
          />
        )}
        {coverNotice && (
          <p className="pst-note pst-note--notice">{coverNotice.message}</p>
        )}
      </section>

      <button type="button" className="pst-order" onClick={onBlocks}>
        {ICONS.grip}
        <span className="pst-order__words">
          <b>Block order</b>
          <span>Drag blocks in the Blocks tab</span>
        </span>
        {ICONS.chevron}
      </button>
    </div>
  );
}
