// How the payment partner's card boxes and the bank's step look (owner, 23 Dec 2026). The partner
// draws them in its own frames, where our stylesheet can't reach, so the page's colours and font go
// through the options it accepts. It refuses var(), calc(), clear colours and inset shadows, and one
// refused value drops its whole rule: test/pay-box-look.test.mjs keeps to what it takes.

const TOKENS = ['card', 'fg', 'sub', 'acc', 'bad', 'ok'] as const;
type BoxColours = Record<(typeof TOKENS)[number], string>;

export interface PartnerLook {
  theme?: 'night';
  variables: Record<string, string>;
  rules?: Record<string, Record<string, string>>;
}
export interface PartnerFont {
  family: string;
  src: string;
  weight: string;
}

/** The email field's look (hosted-checkout.css .tpr-fld), so the boxes read as one form with it. */
export function boxLook(colours: BoxColours, family: string): PartnerLook {
  const { card, fg, sub, acc, bad, ok } = colours;
  return {
    // The partner checks its words' contrast against its theme's own background: dark for a dark card.
    ...(isDark(card) && { theme: 'night' as const }),
    variables: {
      // No colorBackground: with one, its frame stops being clear, and as it rounds the frame's height
      // up, a line of its white page shows under each box (owner, 24 Dec 2026).
      colorPrimary: acc,
      colorText: fg,
      colorTextSecondary: sub,
      colorTextPlaceholder: sub,
      colorIcon: sub,
      colorDanger: bad,
      colorSuccess: ok,
      fontFamily: family,
      fontSizeBase: '16px',
      fontWeightNormal: '600',
      fontWeightMedium: '700',
      borderRadius: '14px',
      focusBoxShadow: `0 0 0 2px ${acc}`,
    },
    rules: {
      '.Label': { fontSize: '14.5px', fontWeight: '700', marginBottom: '6px' },
      '.Input': {
        backgroundColor: card,
        border: `1.5px solid ${sub}`,
        borderRadius: '14px',
        padding: '12px 14px',
        fontWeight: '600',
      },
      '.Input:focus': {
        borderColor: acc,
        boxShadow: `0 0 0 2px ${acc}`,
      },
      '.Input--invalid': { borderColor: bad },
      '.Input--invalid:focus': {
        borderColor: bad,
        boxShadow: `0 0 0 2px ${bad}`,
      },
    },
  };
}

/**
 * The page's own font, by the stack in use: Inter in a creator's style, else Manrope. The frame loads
 * the site's own file (next.config headers let it), never a font service.
 */
export function boxFonts(stack: string): {
  family: string;
  fonts: PartnerFont[];
} {
  const inter = /inter/i.test(stack);
  const family = inter ? 'TipMe Inter' : 'TipMe Manrope';
  const file = inter
    ? new URL('../../fonts/Inter-400-700.woff2', import.meta.url)
    : new URL('../../fonts/Manrope-Latin.woff2', import.meta.url);
  return {
    family: `'${family}', system-ui, sans-serif`,
    fonts: ['600', '700'].map((weight) => ({
      family,
      src: `url(${file.href})`,
      weight,
    })),
  };
}

/** A computed colour's parts: red, green and blue from 0 to 255, then how solid it is. */
function parts(colour: string): [number, number, number, number] {
  const [r = 0, g = 0, b = 0, solid = 1] = (
    colour.replace(/^color\(srgb/, '').match(/-?[\d.]+(?:e-?\d+)?/g) ?? []
  ).map(Number);
  const scale = colour.startsWith('color(srgb') ? 255 : 1;
  return [r * scale, g * scale, b * scale, solid];
}

/**
 * A computed colour as a plain one, laid over the card if it is see-through. Worked out here, not read
 * back from a canvas: browsers that guard against tracking (Brave) change what a canvas gives back.
 */
export function plainColour(colour: string, card: string): string {
  const [under, over] = [parts(card), parts(colour)];
  return `#${[0, 1, 2]
    .map((i) => over[i]! * over[3] + under[i]! * (1 - over[3]))
    .map((part) => Math.round(Math.min(255, Math.max(0, part))))
    .map((part) => part.toString(16).padStart(2, '0'))
    .join('')}`;
}

function isDark(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return r! * 0.299 + g! * 0.587 + b! * 0.114 < 128;
}

/** The colours in force on the page now, as plain ones. */
function readColours(root: HTMLElement): BoxColours {
  const probe = document.createElement('i');
  probe.hidden = true;
  root.append(probe);
  const computed = (token: string) => {
    probe.style.color = `var(--${token})`;
    return getComputedStyle(probe).color;
  };
  const card = computed('card');
  const colours = Object.fromEntries(
    TOKENS.map((token) => [token, plainColour(computed(token), card)]),
  ) as BoxColours;
  probe.remove();
  return colours;
}

/** Everything the partner's script is told about looks, read once the page has its own. */
export function readBoxLook(root: HTMLElement): {
  appearance: PartnerLook;
  fonts: PartnerFont[];
} {
  const { family, fonts } = boxFonts(getComputedStyle(root).fontFamily);
  return { appearance: boxLook(readColours(root), family), fonts };
}
