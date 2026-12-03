/*
 * Every word a page template shows, in one client-safe file with no imports (templates design
 * 2026-11-28 §7.3, plan rulings T1 and P-17). Exported on its own as `@tipme/contracts/template-copy`
 * so the public tip form can read a label without shipping the contracts barrel (its zod schemas);
 * the barrel re-exports it too. apps/web/test/contracts-client-imports.test.mjs keeps both true.
 * A future translation has this one file to translate. The editor's own UI words are not here.
 */

export type StudioTemplateId =
  'personal' | 'musician' | 'creator' | 'consultant' | 'seller' | 'creative';

export type TipLabelId =
  | 'appreciate-me'
  | 'support-my-work'
  | 'send-some-love'
  | 'say-thank-you'
  | 'tip-the-artist'
  | 'support-my-music'
  | 'show-some-love'
  | 'support-my-content'
  | 'fuel-my-next-video'
  | 'send-a-tip'
  | 'appreciate-my-work'
  | 'support-our-brand'
  | 'support-my-art';

export type LinkLabelId =
  | 'listen-spotify'
  | 'listen-applemusic'
  | 'listen-audiomack'
  | 'listen-boomplay'
  | 'listen-soundcloud'
  | 'stream-new-song'
  | 'watch-youtube'
  | 'watch-videos'
  | 'watch-live'
  | 'follow-instagram'
  | 'follow-tiktok'
  | 'connect-linkedin'
  | 'join-community'
  | 'join-channel'
  | 'support-patreon'
  | 'read-newsletter'
  | 'read-articles'
  | 'my-blog'
  | 'my-portfolio'
  | 'my-photos'
  | 'travel-diaries'
  | 'behind-the-scenes'
  | 'book-a-call'
  | 'book-me'
  | 'book-a-session'
  | 'view-services'
  | 'get-in-touch'
  | 'say-hello'
  | 'shop-all'
  | 'visit-store'
  | 'shop-prints'
  | 'track-order'
  | 'contact-support';

export type TemplateHintId =
  | 'moments'
  | 'my-music'
  | 'upcoming-shows'
  | 'my-work'
  | 'about-me'
  | 'what-i-offer'
  | 'new-in'
  | 'about-brand'
  | 'my-portfolio';

export type RowGlyphId =
  | 'calendar'
  | 'bag'
  | 'chat'
  | 'pen'
  | 'grid'
  | 'image'
  | 'plane'
  | 'people'
  | 'truck'
  | 'headset'
  | 'menu';

const tip = (line: string, withAmount?: (amount: string) => string) => ({
  line,
  withAmount: withAmount ?? ((amount: string) => `${line} · ${amount}`),
});

export const TEMPLATE_COPY: {
  /** The picker's card names (§6.1). */
  name: Record<StudioTemplateId, string>;
  /** The picker's one line each (plan ruling T6). */
  describe: Record<StudioTemplateId, string>;
  /** A row's words (§7.2's Text column). */
  link: Record<LinkLabelId, string>;
  /** `line` is Creator's line 1; `withAmount` is Professional's pill. */
  tip: Record<TipLabelId, { line: string; withAmount(amount: string): string }>;
  /** Starter heading placeholders; never stored (plan ruling T5). */
  hint: Record<TemplateHintId, string>;
} = {
  name: {
    personal: 'Personal and lifestyle',
    musician: 'Musician',
    creator: 'Content creator',
    consultant: 'Consultant',
    seller: 'Seller',
    creative: 'Artist or designer',
  },
  describe: {
    personal: 'Your moments, links and a warm thank-you',
    musician: 'Your music, shows and where to stream',
    creator: 'Your videos, socials and a big Tip button',
    consultant: 'Your services, a call link and kind words',
    seller: 'Your brand, products and store links',
    creative: 'Your portfolio, services and prints',
  },
  link: {
    'listen-spotify': 'Listen on Spotify',
    'listen-applemusic': 'Listen on Apple Music',
    'listen-audiomack': 'Listen on Audiomack',
    'listen-boomplay': 'Listen on Boomplay',
    'listen-soundcloud': 'Listen on SoundCloud',
    'stream-new-song': 'Stream my new song',
    'watch-youtube': 'Watch on YouTube',
    'watch-videos': 'Watch my videos',
    'watch-live': 'Watch me live',
    'follow-instagram': 'Follow on Instagram',
    'follow-tiktok': 'Follow on TikTok',
    'connect-linkedin': 'Connect on LinkedIn',
    'join-community': 'Join my community',
    'join-channel': 'Join our channel',
    'support-patreon': 'Support me on Patreon',
    'read-newsletter': 'Read my newsletter',
    'read-articles': 'Read my articles',
    'my-blog': 'My blog',
    'my-portfolio': 'My portfolio',
    'my-photos': 'My photos',
    'travel-diaries': 'Travel diaries',
    'behind-the-scenes': 'Behind the scenes',
    'book-a-call': 'Book a call',
    'book-me': 'Book me',
    'book-a-session': 'Book a session',
    'view-services': 'View services',
    'get-in-touch': 'Get in touch',
    'say-hello': 'Say hello',
    'shop-all': 'Shop all products',
    'visit-store': 'Visit our store',
    'shop-prints': 'Shop my prints',
    'track-order': 'Track your order',
    'contact-support': 'Contact support',
  },
  tip: {
    'appreciate-me': tip('Appreciate me'),
    'support-my-work': tip('Support my work'),
    'send-some-love': tip('Send some love'),
    'say-thank-you': tip('Say thank you'),
    'tip-the-artist': tip('Tip the artist'),
    'support-my-music': tip('Support my music'),
    'show-some-love': tip('Show some love'),
    'support-my-content': tip('Support my content'),
    'fuel-my-next-video': tip('Fuel my next video'),
    // The one exception keeps the C/P wording: "Send a ₦2,000 tip".
    'send-a-tip': tip('Send a tip', (amount) => `Send a ${amount} tip`),
    'appreciate-my-work': tip('Appreciate my work'),
    'support-our-brand': tip('Support our brand'),
    'support-my-art': tip('Support my art'),
  },
  hint: {
    moments: 'e.g. Moments I love',
    'my-music': 'e.g. My music',
    'upcoming-shows': 'e.g. Upcoming shows',
    'my-work': 'e.g. My work',
    'about-me': 'e.g. About me',
    'what-i-offer': 'e.g. What I offer',
    'new-in': 'e.g. New in',
    'about-brand': 'e.g. About our brand',
    'my-portfolio': 'e.g. My portfolio',
  },
};

/*
 * The pill rule (§8.1): the Professional pill shows "label · amount" only when that fits on one
 * line, by arithmetic, so the server and the client agree and the page reads no layout.
 *
 * Every number below is MEASURED, never estimated: Studio Inter (apps/web/public/fonts/studio/
 * inter-400-800.woff2) loaded by @font-face, 600 17px, tabular-nums lining-nums and the pill's
 * `letter-spacing: -0.01em` (ruling P-9), in Chromium, in a DOM span (white-space: pre). A canvas
 * `measureText` on a font the page has not loaded measures the fallback face and is ~7-30% off,
 * which is what the spec's first figures were. Regenerate or verify with:
 *   pnpm --filter @tipme/contracts build && node scripts/measure-template-copy.mjs --check
 * (drop --check to print fresh values). Tolerance 0.5 px.
 */

/** Each tip label's own width at Studio Inter 17 px 600, in px (generated, §8.1). */
export const TIP_LABEL_WIDTH: Record<TipLabelId, number> = {
  'appreciate-me': 117.75,
  'support-my-work': 138.78,
  'send-some-love': 128.14,
  'say-thank-you': 114.2,
  'tip-the-artist': 102.14,
  'support-my-music': 146.95,
  'show-some-love': 131.84,
  'support-my-content': 160.16,
  'fuel-my-next-video': 151.5,
  'send-a-tip': 80.39,
  'appreciate-my-work': 162.2,
  'support-our-brand': 147.84,
  'support-my-art': 120.72,
};

/** One glyph each of the amount: the naira sign, a tabular digit, a comma or a point. */
export const AMOUNT_GLYPH = { naira: 12.78, digit: 10.83, mark: 4.4 } as const;
/** The " · " between a label and its amount. */
export const TIP_SEPARATOR_WIDTH = 14.05;
/** "Send a " plus " tip": the words around the amount in "Send a ₦2,000 tip". */
export const SEND_A_TIP_FRAME_WIDTH = 84.78;

/**
 * The pill's text width at 320 px, less 4 px for platform differences (ruling P-10, plan T12),
 * read from the built professional.css in Chromium at a 320 px page:
 *   264 pill - 2 x 20 padding - 2 x 1 border - 18 heart - 8 gap = 196 text, less 4 = 192.
 * tests/e2e/studio-templates.spec.ts ("PILL_TEXT_MAX is the 320 px pill's text width less 4")
 * re-reads it from the page; the spec's 190/186 came from the boards, before the pill was built.
 */
export const PILL_TEXT_MAX = 192;

/** The width of a formatted amount ("₦2,000"): the figures are tabular, so only the characters count. */
export function amountWidth(formatted: string): number {
  let width = 0;
  for (const ch of formatted)
    width +=
      ch === '₦'
        ? AMOUNT_GLYPH.naira
        : ch === ',' || ch === '.'
          ? AMOUNT_GLYPH.mark
          : AMOUNT_GLYPH.digit;
  return width;
}

/** §8.1: whether "label · amount" (or "Send a ₦… tip") fits Professional's pill on one line. */
export function tipPillFits(label: TipLabelId, formatted: string): boolean {
  const frame =
    label === 'send-a-tip'
      ? SEND_A_TIP_FRAME_WIDTH
      : TIP_LABEL_WIDTH[label] + TIP_SEPARATOR_WIDTH;
  return frame + amountWidth(formatted) <= PILL_TEXT_MAX;
}
