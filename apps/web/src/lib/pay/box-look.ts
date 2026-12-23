// How the payment partner's card boxes and the bank's step look (owner, 23 Dec 2026). The partner
// draws them in its own frames, where our stylesheet can't reach, so the page's colours and font go
// through the options it accepts. It refuses var(), calc(), clear colours and inset shadows, and one
// refused value drops its whole rule: test/pay-box-look.test.mjs keeps to what it takes.

const TOKENS = ['card', 'card2', 'fg', 'sub', 'acc', 'bad', 'ok'] as const;
type BoxColours = Record<(typeof TOKENS)[number], string>;

export interface PartnerLook {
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
    variables: {
      // Solid, not clear: the partner checks its words' contrast against this colour.
      colorBackground: card,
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

/** The bank's step sits on the page's second card colour (pay.css .pay-box). */
export const BANK_BOX_LOOK = ({ card2 }: BoxColours): PartnerLook => ({
  variables: { colorBackground: card2 },
});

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

export const toHex = (pixel: ArrayLike<number>): string =>
  `#${[0, 1, 2].map((i) => (pixel[i] ?? 0).toString(16).padStart(2, '0')).join('')}`;

/** The colours in force on the page now, as plain ones: each is painted over the card and read back. */
function readColours(root: HTMLElement): BoxColours {
  const probe = document.createElement('i');
  probe.hidden = true;
  root.append(probe);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const paint = canvas.getContext('2d', { willReadFrequently: true });
  const computed = (token: string) => {
    probe.style.color = `var(--${token})`;
    return getComputedStyle(probe).color;
  };
  const card = computed('card');
  const colours = Object.fromEntries(
    TOKENS.map((token) => {
      if (!paint) return [token, computed(token)];
      for (const colour of [card, computed(token)]) {
        paint.fillStyle = colour;
        paint.fillRect(0, 0, 1, 1);
      }
      return [token, toHex(paint.getImageData(0, 0, 1, 1).data)];
    }),
  ) as BoxColours;
  probe.remove();
  return colours;
}

/** Everything the partner's script is told about looks, read once the page has its own. */
export function readBoxLook(root: HTMLElement): {
  appearance: PartnerLook;
  fonts: PartnerFont[];
  bank: PartnerLook;
} {
  const colours = readColours(root);
  const { family, fonts } = boxFonts(getComputedStyle(root).fontFamily);
  return {
    appearance: boxLook(colours, family),
    fonts,
    bank: BANK_BOX_LOOK(colours),
  };
}
