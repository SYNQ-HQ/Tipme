/*
 * The page-template catalogue (templates design 2026-11-28 §6.1, §7.1, §7.2; plan ruling T14).
 * A template holds ids only: its name, description, labels and hints are words in
 * template-copy.ts. Every look a template can produce is a style x curated accent x mode the
 * Creator/Professional exhaustive contrast test already proves, so templates add no contrast pair.
 */
import {
  linkKey,
  type SocialLink,
  type SocialPlatform,
} from './social-links.js';
import type { StudioDocument } from './studio-document.js';
import type { StudioMode } from './studio-colour.js';
import type { StudioCuratedAccentId } from './studio-styles.js';
import {
  SEND_A_TIP_FRAME_WIDTH,
  TEMPLATE_COPY,
  TIP_LABEL_WIDTH,
  TIP_SEPARATOR_WIDTH,
  type LinkLabelId,
  type RowGlyphId,
  type StudioTemplateId,
  type TemplateHintId,
  type TipLabelId,
} from './template-copy.js';
import { pillFits, type TipWords } from './tip-pill.js';

export interface StudioTemplate {
  id: StudioTemplateId;
  audience: 'personal'; // 'business' | 'giving' join in phases 2 and 3
  style: 'creator' | 'professional';
  accent: StudioCuratedAccentId | null; // null = the style's own default
  mode: StudioMode; // applied with the template (§9.1)
  starter: readonly {
    kind: 'text' | 'quote' | 'gallery' | 'services' | 'events';
    variant?: 'heading' | 'paragraph';
    hint?: TemplateHintId;
  }[];
  /** Suggested rows, in order, shown in the editor only until the person adds the link. */
  suggestedRows: readonly LinkLabelId[];
  /** Every label a row on this template may use. Includes every suggested row's label. */
  linkLabels: readonly LinkLabelId[];
  /** Tip wording choices. The first is the default. */
  tipLabels: readonly TipLabelId[];
}

export const STUDIO_TEMPLATE_IDS: readonly StudioTemplateId[] = [
  'personal',
  'musician',
  'creator',
  'consultant',
  'seller',
  'creative',
];

const heading = (hint?: TemplateHintId) =>
  ({
    kind: 'text',
    variant: 'heading',
    ...(hint ? { hint } : {}),
  }) as const;
const paragraph = { kind: 'text', variant: 'paragraph' } as const;

/** Suggested rows first, then the rest, in this order (ruling T14). */
const rows = (
  suggestedRows: readonly LinkLabelId[],
  also: readonly LinkLabelId[],
) => ({ suggestedRows, linkLabels: [...suggestedRows, ...also] });

export const STUDIO_TEMPLATES: Record<StudioTemplateId, StudioTemplate> = {
  personal: {
    id: 'personal',
    audience: 'personal',
    style: 'creator',
    accent: 'green',
    mode: 'light',
    starter: [heading('moments'), { kind: 'gallery' }, paragraph],
    ...rows(
      ['my-photos', 'travel-diaries', 'watch-videos'],
      [
        'follow-instagram',
        'follow-tiktok',
        'watch-youtube',
        'behind-the-scenes',
        'my-blog',
        'read-newsletter',
        'join-community',
        'say-hello',
      ],
    ),
    tipLabels: [
      'appreciate-me',
      'support-my-work',
      'send-some-love',
      'say-thank-you',
    ],
  },
  musician: {
    id: 'musician',
    audience: 'personal',
    style: 'creator',
    accent: 'rose',
    mode: 'dark',
    starter: [
      heading('my-music'),
      { kind: 'gallery' },
      heading('upcoming-shows'),
      { kind: 'events' },
      { kind: 'quote' },
    ],
    ...rows(
      [
        'stream-new-song',
        'listen-spotify',
        'listen-audiomack',
        'follow-instagram',
      ],
      [
        'listen-applemusic',
        'listen-boomplay',
        'listen-soundcloud',
        'watch-youtube',
        'watch-videos',
        'watch-live',
        'behind-the-scenes',
        'follow-tiktok',
        'book-me',
        'join-community',
        'support-patreon',
      ],
    ),
    tipLabels: [
      'tip-the-artist',
      'support-my-music',
      'support-my-work',
      'show-some-love',
    ],
  },
  creator: {
    id: 'creator',
    audience: 'personal',
    style: 'creator',
    accent: null,
    mode: 'dark',
    starter: [
      heading('my-work'),
      { kind: 'gallery' },
      heading('about-me'),
      paragraph,
      { kind: 'quote' },
    ],
    ...rows(
      ['watch-youtube', 'watch-live', 'support-patreon'],
      [
        'watch-videos',
        'behind-the-scenes',
        'follow-instagram',
        'follow-tiktok',
        'join-community',
        'join-channel',
        'read-newsletter',
        'shop-all',
      ],
    ),
    tipLabels: [
      'support-my-work',
      'support-my-content',
      'fuel-my-next-video',
      'appreciate-me',
    ],
  },
  consultant: {
    id: 'consultant',
    audience: 'personal',
    style: 'professional',
    accent: 'ink',
    mode: 'light',
    starter: [
      heading('about-me'),
      paragraph,
      heading('what-i-offer'),
      { kind: 'services' },
    ],
    ...rows(
      ['book-a-call', 'view-services', 'connect-linkedin'],
      [
        'book-a-session',
        'get-in-touch',
        'say-hello',
        'read-articles',
        'my-blog',
        'read-newsletter',
      ],
    ),
    tipLabels: ['send-a-tip', 'say-thank-you', 'appreciate-my-work'],
  },
  seller: {
    id: 'seller',
    audience: 'personal',
    style: 'professional',
    accent: 'blue',
    mode: 'light',
    starter: [
      heading('new-in'),
      { kind: 'gallery' },
      heading('about-brand'),
      paragraph,
    ],
    ...rows(
      ['shop-all', 'visit-store', 'track-order', 'contact-support'],
      ['get-in-touch', 'follow-instagram', 'follow-tiktok', 'join-channel'],
    ),
    tipLabels: ['support-our-brand', 'send-a-tip', 'say-thank-you'],
  },
  creative: {
    id: 'creative',
    audience: 'personal',
    style: 'professional',
    accent: 'violet',
    mode: 'light',
    starter: [
      heading('my-portfolio'),
      { kind: 'gallery' },
      heading('what-i-offer'),
      { kind: 'services' },
      { kind: 'quote' },
    ],
    ...rows(
      ['my-portfolio', 'view-services', 'shop-prints'],
      [
        'my-photos',
        'book-a-session',
        'book-me',
        'get-in-touch',
        'follow-instagram',
        'behind-the-scenes',
        'read-articles',
      ],
    ),
    tipLabels: ['support-my-art', 'send-a-tip', 'appreciate-my-work'],
  },
};

/** "web" in the spec's table is the `website` site. */
const STREAMING_SITES = [
  'spotify',
  'applemusic',
  'audiomack',
  'boomplay',
  'soundcloud',
] as const;

/** What each label may sit on, so a label never promises another destination (§7.2). */
export const LINK_LABELS: Record<
  LinkLabelId,
  { sites: readonly SocialPlatform[]; glyph?: RowGlyphId }
> = {
  'listen-spotify': { sites: ['spotify'] },
  'listen-applemusic': { sites: ['applemusic'] },
  'listen-audiomack': { sites: ['audiomack'] },
  'listen-boomplay': { sites: ['boomplay'] },
  'listen-soundcloud': { sites: ['soundcloud'] },
  'stream-new-song': { sites: [...STREAMING_SITES, 'youtube'] },
  'watch-youtube': { sites: ['youtube'] },
  'watch-videos': { sites: ['youtube', 'tiktok', 'instagram', 'facebook'] },
  'watch-live': { sites: ['twitch', 'kick', 'youtube', 'tiktok'] },
  'follow-instagram': { sites: ['instagram'] },
  'follow-tiktok': { sites: ['tiktok'] },
  'connect-linkedin': { sites: ['linkedin'] },
  'join-community': { sites: ['whatsapp', 'telegram'], glyph: 'people' },
  'join-channel': { sites: ['whatsapp', 'telegram'], glyph: 'people' },
  'support-patreon': { sites: ['patreon'] },
  'read-newsletter': { sites: ['substack'], glyph: 'pen' },
  'read-articles': { sites: ['substack', 'linkedin', 'website'], glyph: 'pen' },
  'my-blog': { sites: ['website', 'substack'], glyph: 'pen' },
  'my-portfolio': { sites: ['website'], glyph: 'grid' },
  'my-photos': { sites: ['instagram', 'website'], glyph: 'image' },
  'travel-diaries': {
    sites: ['website', 'youtube', 'instagram', 'tiktok'],
    glyph: 'plane',
  },
  'behind-the-scenes': { sites: ['youtube', 'tiktok', 'instagram'] },
  'book-a-call': { sites: ['website'], glyph: 'calendar' },
  'book-me': { sites: ['website', 'whatsapp', 'telegram'], glyph: 'calendar' },
  'book-a-session': {
    sites: ['website', 'whatsapp', 'telegram'],
    glyph: 'calendar',
  },
  'view-services': { sites: ['website'], glyph: 'grid' },
  'get-in-touch': { sites: ['website', 'whatsapp', 'telegram'], glyph: 'chat' },
  'say-hello': { sites: ['website', 'whatsapp', 'telegram'], glyph: 'chat' },
  'shop-all': { sites: ['website', 'selar', 'instagram'], glyph: 'bag' },
  'visit-store': { sites: ['website', 'selar'], glyph: 'bag' },
  'shop-prints': { sites: ['website', 'selar'], glyph: 'bag' },
  'track-order': { sites: ['website'], glyph: 'truck' },
  'contact-support': {
    sites: ['website', 'whatsapp', 'telegram'],
    glyph: 'headset',
  },
};

/**
 * The template's labels that may sit on this site, in the template's list order (§10.1's select
 * options, after "The site's own words"; ruling P-8).
 */
export function labelOptions(
  template: StudioTemplateId,
  platform: SocialPlatform,
): LinkLabelId[] {
  return STUDIO_TEMPLATES[template].linkLabels.filter((id) =>
    LINK_LABELS[id].sites.includes(platform),
  );
}

/** What a template changes on the page that shows it (plan ruling T3). */
export interface TemplateView {
  template: StudioTemplateId;
  /** The stored wording, or the template's first. */
  tipLabel: TipLabelId;
  /** `linkKey(url)` → label, for the links shown that the label fits; the rest keep their words. */
  rows: ReadonlyMap<string, LinkLabelId>;
}

/**
 * The template's words for this render (§7.4, ruling T3), on the document the page shows (after
 * `studioShown`) and the links it renders (`visibleLinks`): null unless the document has a
 * template and shows that template's style. A row label applies only while a shown link has its
 * key and is on one of the label's sites; a removed, hidden or changed link keeps its own words.
 */
export function templateView(
  doc: StudioDocument,
  links: readonly SocialLink[],
): TemplateView | null {
  const id = doc.template;
  if (!id || !STUDIO_TEMPLATE_IDS.includes(id)) return null;
  const template = STUDIO_TEMPLATES[id];
  if (doc.style !== template.style) return null;
  const sites = new Map(links.map((l) => [linkKey(l.url), l.platform]));
  const rows = new Map<string, LinkLabelId>();
  for (const { link, label } of doc.linkLabels ?? []) {
    const key = linkKey(link);
    const site = sites.get(key);
    if (
      site !== undefined &&
      !rows.has(key) &&
      template.linkLabels.includes(label) &&
      LINK_LABELS[label].sites.includes(site)
    )
      rows.set(key, label);
  }
  const tipLabel =
    doc.tipLabel && template.tipLabels.includes(doc.tipLabel)
      ? doc.tipLabel
      : template.tipLabels[0]!;
  return { template: id, tipLabel, rows };
}

/**
 * §9.2: hints are never stored, so the editor derives them. When the blocks start with the
 * template's starter sequence (same kinds in the same order, and the same variant for text), each
 * starter heading still empty gets its template hint, by block id. Anything else: none, and the
 * editor's generic hints apply.
 */
export function starterHints(
  doc: StudioDocument,
): Record<string, TemplateHintId> {
  const id = doc.template;
  if (!id || !STUDIO_TEMPLATE_IDS.includes(id)) return {};
  const { starter } = STUDIO_TEMPLATES[id];
  if (doc.blocks.length < starter.length) return {};
  const matches = starter.every((part, i) => {
    const block = doc.blocks[i]!;
    return (
      block.kind === part.kind &&
      (block.kind !== 'text' || block.variant === part.variant)
    );
  });
  if (!matches) return {};
  const hints: Record<string, TemplateHintId> = {};
  starter.forEach((part, i) => {
    const block = doc.blocks[i]!;
    if (part.hint && block.kind === 'text' && block.text === '')
      hints[block.id] = part.hint;
  });
  return hints;
}

/**
 * A tip label's words as the public tip form needs them (§8.1, ruling T4-c): the server resolves
 * them, so the form ships no word table. `withAmount` is split around the amount; `frame` is the
 * measured width beside it ("Send a " + " tip", or the label and " · ").
 */
export function tipWords(label: TipLabelId): TipWords {
  const { line, withAmount } = TEMPLATE_COPY.tip[label];
  const mark = '\u0000';
  const [before = '', after = ''] = withAmount(mark).split(mark);
  return {
    line,
    before,
    after,
    frame:
      label === 'send-a-tip'
        ? SEND_A_TIP_FRAME_WIDTH
        : TIP_LABEL_WIDTH[label] + TIP_SEPARATOR_WIDTH,
  };
}

/** §8.1: whether "label · amount" (or "Send a ₦… tip") fits Professional's pill on one line. */
export function tipPillFits(label: TipLabelId, formatted: string): boolean {
  return pillFits(tipWords(label).frame, formatted);
}
