/**
 * Page Studio's Style tab (styles spec §10; plan Task 12, PR 4a): its pure parts. Plain TypeScript
 * with no `@/` imports, so its unit test runs in Node (test/studio-editor.test.mjs). Every function
 * returns a document the strict schema accepts: a style, an accent id (or null for the style's
 * own), a mode and a cover type. Nothing here produces CSS.
 */
import {
  CLASSIC_PURPLE,
  STUDIO_ACCENTS,
  STUDIO_CURATED_ACCENT_IDS,
  fixedAccent,
  STUDIO_FREE_STYLES,
  STUDIO_STYLES,
  STUDIO_STYLE_IDS,
  photoAccentNotice,
  type PhotoAccentFailed,
  type PhotoAccentValues,
  type StudioAccentId,
  type StudioCoverType,
  type StudioDocument,
  type StudioDraftCover,
  type StudioMode,
  type StudioStyleId,
} from '@tipme/contracts';

type Plan = 'free' | 'pro';
type PhotoAccent = PhotoAccentValues | PhotoAccentFailed | null;

/** "From your photo" (§6). */
export const PHOTO_ACCENT_NAME = 'From your photo';

/**
 * The document in another style (§10, "Switching style keeps everything the new style can use"):
 * an explicit accent, the mode and the blocks stay. The cover type is the person's last explicit
 * choice (`wanted`, kept by the editor outside the document) when the new style offers it, else the
 * document's when it does, else Your cover (Review Focus 5). So arrowing past Signboard or Sprint
 * (no gradient) never loses a Gradient choice: the next style that offers it gets it back. An accent
 * left at the style's own (null) stays null, so each style opens in its own colour.
 */
export function withStyle(
  doc: StudioDocument,
  style: StudioStyleId,
  wanted?: StudioCoverType,
): StudioDocument {
  const offered = STUDIO_STYLES[style].covers;
  const cover =
    wanted && offered.includes(wanted)
      ? wanted
      : offered.includes(doc.cover)
        ? doc.cover
        : 'yours';
  return { ...doc, style, cover };
}

/** The document with this accent; null is the style's own (TipMe purple on Classic and Creator). */
export function withAccent(
  doc: StudioDocument,
  accent: StudioAccentId | null,
): StudioDocument {
  return { ...doc, accent };
}

export const withMode = (
  doc: StudioDocument,
  mode: StudioMode,
): StudioDocument => ({ ...doc, mode });

export const withCover = (
  doc: StudioDocument,
  cover: StudioCoverType,
): StudioDocument => ({ ...doc, cover });

/** One accent swatch. `value` null is TipMe purple (Classic's and Creator's own, stored as none). */
export interface AccentChoice {
  value: StudioAccentId | null;
  /** The swatch's accessible name. */
  name: string;
  /** The fill drawn (light mode); null for the photo swatch, which is drawn as a cone. */
  fill: string | null;
  /** aria-disabled: Free, or Pro without a profile photo. */
  disabled: boolean;
}

/**
 * The swatches in order (§10.3): TipMe purple first on every style whose own accent it is (a null
 * `defaultAccent`: Classic, owner 17 Nov; Creator, addendum §5.1), the eight curated accents, then
 * "From your photo", which is Pro and needs a profile photo.
 */
export function accentChoices(
  style: StudioStyleId,
  plan: Plan,
  hasAvatar = true,
): AccentChoice[] {
  // Today's eight: the poster Studio's page colours (`STUDIO_PAGE_COLOUR_IDS`) aren't offered here.
  const curated = STUDIO_CURATED_ACCENT_IDS.map((id) => ({
    value: id,
    name: STUDIO_ACCENTS[id].name,
    fill: STUDIO_ACCENTS[id].light.fill,
    disabled: false,
  }));
  return [
    ...(STUDIO_STYLES[style].defaultAccent === null
      ? [
          {
            value: null,
            name: CLASSIC_PURPLE.name,
            fill: CLASSIC_PURPLE.light.fill,
            disabled: false,
          },
        ]
      : []),
    ...curated,
    {
      value: 'photo',
      name: PHOTO_ACCENT_NAME,
      fill: null,
      disabled: plan !== 'pro' || !hasAvatar,
    },
  ];
}

/**
 * The swatch shown selected: the stored accent, or the style's own while none is picked. Null is
 * TipMe purple (Classic, Creator).
 */
export function selectedAccent(doc: StudioDocument): StudioAccentId | null {
  return doc.accent ?? STUDIO_STYLES[doc.style].defaultAccent;
}

/** The accent's name, after "Accent" (§10.3). */
export function accentHeading(doc: StudioDocument): string {
  const id = selectedAccent(doc);
  if (id === null) return CLASSIC_PURPLE.name;
  if (id === 'photo') return PHOTO_ACCENT_NAME;
  return fixedAccent(id).name;
}

/** The line under the swatches, or null when there is nothing to say (§6, §10.3). */
export function accentNote(
  doc: StudioDocument,
  facts: { plan: Plan; hasAvatar: boolean; photoAccent: PhotoAccent },
): string | null {
  if (facts.plan !== 'pro') return '“From your photo” comes with Pro.';
  if (!facts.hasAvatar) return 'Add a profile photo to use this.';
  if (doc.accent !== 'photo') return null;
  const picked =
    'Picked from your profile photo and checked for contrast in light and dark.';
  const notice = photoAccentNotice(facts.photoAccent);
  return notice ? `${picked} ${notice}` : picked;
}

/** "Clear, Quiet, bright, precise. Free." (the card's accessible name); Classic adds "The default." */
export function styleCardLabel(style: StudioStyleId): string {
  const s = STUDIO_STYLES[style];
  const plan = s.plan === 'pro' ? 'Pro' : 'Free';
  return `${s.name}, ${s.mood}. ${plan}.${style === 'classic' ? ' The default.' : ''}`;
}

/** Beside "Style": "4 of 11 free" on Free, "11 styles" on Pro (§10.2). */
export function styleHeading(plan: Plan): string {
  const all = STUDIO_STYLE_IDS.length;
  return plan === 'pro'
    ? `${all} styles`
    : `${STUDIO_FREE_STYLES.length} of ${all} free`;
}

/** "A, B, C and D". */
const listed = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** The Free banner under the cards (§10.2), after its PRO badge. */
export function proBanner(): string {
  const pro = STUDIO_STYLE_IDS.filter((id) => STUDIO_STYLES[id].plan === 'pro');
  return `${listed(pro.map((id) => STUDIO_STYLES[id].name))} come with Pro.`;
}

export const COVER_LABEL: Record<StudioCoverType, string> = {
  yours: 'Your cover',
  gradient: 'Gradient',
  plain: 'Plain',
};

/** The Cover control's choices, in the style's order (Signboard and Sprint have no gradient). */
export function coverChoices(
  style: StudioStyleId,
): { value: StudioCoverType; label: string }[] {
  return STUDIO_STYLES[style].covers.map((value) => ({
    value,
    label: COVER_LABEL[value],
  }));
}

export const MODE_LABEL: Record<StudioMode, string> = {
  light: 'Light',
  dark: 'Dark',
  auto: 'Auto',
};

/**
 * "Clear · Blue · Auto · Your cover · 5 blocks" (§12.1, the publish summary), then the cover photo
 * chosen in Studio, when there is one: "· New cover photo" or "· Cover photo removed".
 */
export function styleSummary(
  doc: StudioDocument,
  blockCount: number,
  draftCover: StudioDraftCover = null,
): string {
  const cover = coverPublishItem(draftCover);
  return [
    STUDIO_STYLES[doc.style].name,
    accentHeading(doc),
    MODE_LABEL[doc.mode],
    COVER_LABEL[doc.cover],
    `${blockCount} ${blockCount === 1 ? 'block' : 'blocks'}`,
    ...(cover ? [cover] : []),
  ].join(' · ');
}

/**
 * The photo-led styles (parts.tsx `STYLE_COVER`; a unit test holds the two lists equal): their
 * phone hero is a 4:5 box filled by the cover, so a framed phone crop shows there.
 */
export const PHOTO_LED_STYLES: readonly StudioStyleId[] = [
  'stage',
  'horizon',
  'creator',
  'professional',
];

/** The Style tab's one line when the cover's phone crop is the automatic one (addendum A6). */
export const FRAMING_NUDGE = 'Add a phone framing for a sharper cover';

/**
 * Whether the Style tab asks for a phone framing: a photo-led style, Your cover, and an uploaded
 * cover whose phone crop is the automatic one. Never for a framed cover, a design or no cover
 * (`framing` null), and never on Gradient or Plain. Not a design-check notice: publish never waits.
 */
export function coverNeedsFraming(
  doc: StudioDocument,
  framing: 'framed' | 'automatic' | null,
): boolean {
  return (
    PHOTO_LED_STYLES.includes(doc.style) &&
    doc.cover === 'yours' &&
    framing === 'automatic'
  );
}

/**
 * The cover photo chosen in Studio (spec 2026-12-07-studio-cover-upload §4.3–4.4): its words.
 * Errors and the limits line are Settings' own (`photoErrors`, `COVER_LIMITS`).
 */
export const COVER_WORDS = {
  draftPhoto: 'New cover · goes live when you publish.',
  draftRemoval: 'Your cover photo will be removed when you publish.',
  remove: 'Remove photo',
  keepLive: 'Keep my live cover',
  liveChanged:
    'Your live cover changed after you chose this one. Publishing uses the one here.',
  removeFailed: 'We couldn’t remove that. Please try again.',
  keepFailed: 'We couldn’t keep your live cover. Please try again.',
} as const;

/**
 * Whether the live cover was set or removed (in Settings, by staff) after the draft cover was
 * chosen. Both are ISO times from the database's clock in the same zone and precision, so the
 * strings compare in time order.
 */
export function liveChangedAfter(
  draftCover: StudioDraftCover,
  liveCoverChangedAt: string | null,
): boolean {
  return Boolean(
    draftCover &&
    liveCoverChangedAt &&
    liveCoverChangedAt > draftCover.createdAt,
  );
}

/**
 * The line under the cover picker: null with no draft cover (the picker shows what is live), else
 * what Publish will do, then, when the live cover changed after this one was chosen, that it did.
 * A removal whose live photo has gone since (a staff removal) has nothing left to remove.
 */
export function coverStatusLine(
  draftCover: StudioDraftCover,
  liveHasPhoto: boolean,
  liveChangedAfterDraft: boolean,
): string | null {
  if (!draftCover) return null;
  const said =
    draftCover.action !== 'remove'
      ? COVER_WORDS.draftPhoto
      : liveHasPhoto
        ? COVER_WORDS.draftRemoval
        : null;
  const lines = [said, liveChangedAfterDraft ? COVER_WORDS.liveChanged : null];
  return lines.filter(Boolean).join(' ') || null;
}

/** Whether the picker shows a photo (and "Remove photo"): the draft photo, else the live one. */
export function coverHasPhoto(
  draftCover: StudioDraftCover,
  liveHasPhoto: boolean,
): boolean {
  return draftCover ? draftCover.action === 'replace' : liveHasPhoto;
}

/**
 * "Keep my live cover" forgets the draft cover. Shown with a draft only while there is a live
 * photo to keep: without one, "Remove photo" (a new photo) or Discard (a removal) does the same.
 */
export function keepLiveShown(
  draftCover: StudioDraftCover,
  liveHasPhoto: boolean,
): boolean {
  return draftCover !== null && liveHasPhoto;
}

/** The publish summary's cover item: "New cover photo", "New cover" (one of TipMe's),
 * "Cover photo removed", or none. */
export function coverPublishItem(draftCover: StudioDraftCover): string | null {
  if (!draftCover) return null;
  if (draftCover.action === 'design') return 'New cover';
  return draftCover.action === 'replace'
    ? 'New cover photo'
    : 'Cover photo removed';
}
