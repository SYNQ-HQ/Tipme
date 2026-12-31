import '~/native/boot';
import { act, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { offerNoMore } from '~/alerts/alerts';
import { APP } from './developers-help';
import { ADAEZE } from './made-up/parts/business';
import { open } from './open';
import { press } from './seen';

// Words can be read on what they stand on, light and dark, on every page that opens by itself. Each phone has
// its own colours, so a colour written into a page both use can be right on one and gone on the other.
let mockLook = 'light';
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  default: () => mockLook,
}));
beforeEach(() => {
  localStorage.clear();
  offerNoMore('adaeze');
});

type Rgb = readonly [number, number, number];
type Drawn = {
  type: string;
  props?: Record<string, unknown>;
  children?: unknown[];
};
/** '#rgb', '#rrggbb' or '#rrggbbaa', and how much of it there is; null: some other kind of colour. */
function colour(value: unknown): { rgb: Rgb; much: number } | null {
  if (typeof value !== 'string') return null;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value)?.[1];
  if (!hex) return null;
  const long = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  const at = (i: number) => parseInt(long.slice(i, i + 2), 16);
  return {
    rgb: [at(0), at(2), at(4)],
    much: long.length === 8 ? at(6) / 255 : 1,
  };
}
const over = (top: Rgb, much: number, under: Rgb): Rgb => [
  top[0] * much + under[0] * (1 - much),
  top[1] * much + under[1] * (1 - much),
  top[2] * much + under[2] * (1 - much),
];
const light = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const between = (a: Rgb, b: Rgb) => {
  const [x, y] = [light(a), light(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
};

/** What is drawn by something other than a plain colour: a picture, a gradient, the phone's own material. */
const PAINTED = /Svg|Image|Gradient|Blur|Glass|Video|WebView/;
const covers = (node: Drawn): boolean => {
  const style = StyleSheet.flatten(node.props?.style as never) as
    Record<string, unknown> | undefined;
  if (style?.position !== 'absolute') return false;
  const painted = (one: unknown): boolean =>
    Boolean(one) &&
    typeof one === 'object' &&
    (PAINTED.test((one as Drawn).type) ||
      ((one as Drawn).children ?? []).some(painted));
  return painted(node);
};

/** Every run of words that can't be read, with its colours. */
function hardToRead(): string[] {
  const found: string[] = [];
  const walk = (
    node: unknown,
    ground: Rgb | null,
    words: { color: unknown; size: number; weight: string },
    faint: boolean,
  ) => {
    if (typeof node === 'string') {
      const ink = colour(words.color);
      if (!ground || !ink || faint || !node.trim()) return;
      const seen = over(ink.rgb, ink.much, ground);
      const ratio = between(seen, ground);
      const large =
        words.size >= 24 ||
        (words.size >= 18.66 && /bold|[789]00/i.test(words.weight));
      if (ratio < (large ? 3 : 4.5))
        found.push(
          `${ratio.toFixed(2)} "${node}" ${String(words.color)} on ${ground.map((v) => Math.round(v)).join(',')}`,
        );
      return;
    }
    if (Array.isArray(node)) {
      for (const one of node) walk(one, ground, words, faint);
      return;
    }
    const one = node as Drawn | null;
    if (!one?.type) return;
    if (/^RNSVG/.test(one.type)) return;
    const style = (StyleSheet.flatten(one.props?.style as never) ??
      {}) as Record<string, unknown>;
    let here = ground;
    if (style.backgroundColor !== undefined) {
      const back = colour(style.backgroundColor);
      if (back)
        here =
          back.much === 1 || !ground
            ? back.much === 1
              ? back.rgb
              : null
            : over(back.rgb, back.much, ground);
      else if (style.backgroundColor !== 'transparent') here = null;
    }
    if (style.experimental_backgroundImage ?? style.backgroundImage)
      here = null;
    const next = {
      color: style.color ?? words.color,
      size: typeof style.fontSize === 'number' ? style.fontSize : words.size,
      weight:
        `${String(style.fontWeight ?? '')} ${String(style.fontFamily ?? '')}`.trim() ||
        words.weight,
    };
    // Something switched off, or on its way in, isn't held to it.
    const state = one.props?.accessibilityState as
      { disabled?: boolean } | undefined;
    const off =
      faint ||
      state?.disabled === true ||
      (typeof style.opacity === 'number' && style.opacity < 1);
    for (const child of one.children ?? []) {
      walk(child, here, next, off);
      if (child && typeof child === 'object' && covers(child as Drawn))
        here = null;
    }
  };
  walk(
    screen.toJSON(),
    null,
    { color: '#000000', size: 14, weight: '' },
    false,
  );
  return [...new Set(found)];
}

const PAGES = `
/dashboard /dashboard/tips /dashboard/find /dashboard/earnings /dashboard/withdraw /dashboard/withdrawals
/dashboard/notifications /dashboard/more /dashboard/help /dashboard/whats-new /dashboard/work
/dashboard/work?at=ADAEZE /dashboard/campaigns /dashboard/campaigns/new /dashboard/qr /dashboard/qr/print
/dashboard/referrals /dashboard/pro /dashboard/pro/all /dashboard/page /dashboard/page/about
/dashboard/page/amounts /dashboard/page/links /dashboard/page/links/add /dashboard/page/thanks
/dashboard/page/username /dashboard/studio /dashboard/settings /dashboard/settings/data
/dashboard/settings/notifications /dashboard/settings/paid /dashboard/settings/plan
/dashboard/settings/security /dashboard/settings/look /dashboard/welcome /dashboard/developers
/dashboard/developers/apps /dashboard/developers/apps/new /dashboard/developers/button
/dashboard/developers/keys /dashboard/developers/log /dashboard/developers/usage
/dashboard/developers/usage/plans /dashboard/developers/webhooks /dashboard/business
/dashboard/business/apply /dashboard/business/codes /dashboard/business/codes/print
/dashboard/business/customers /dashboard/business/details /dashboard/business/details/bank
/dashboard/business/details/plan /dashboard/business/free /dashboard/business/invite
/dashboard/business/report /dashboard/business/team /dashboard/business/team/share
/dashboard/business/week /dashboard/business/withdraw /dashboard/business/withdrawals /dashboard/giving
/dashboard/giving/codes /dashboard/giving/codes/print /dashboard/giving/gifts /dashboard/giving/given
/dashboard/giving/invite /dashboard/giving/log /dashboard/giving/look /dashboard/giving/money
/dashboard/giving/page /dashboard/giving/page/about /dashboard/giving/page/bank
/dashboard/giving/page/branches /dashboard/giving/page/check /dashboard/giving/page/plan
/dashboard/giving/page/purposes /dashboard/giving/people /dashboard/giving/register
/dashboard/giving/reports /dashboard/giving/withdraw /dashboard/tips/tip_ade_1
/dashboard/reports/2026-W52 /dashboard/developers/apps/APP /start /sign-in /sign-up /recover
`
  .trim()
  .replace('ADAEZE', ADAEZE)
  .replace('apps/APP', `apps/${APP}`)
  .split(/\s+/);

test('it finds words that can’t be read', () => {
  expect(between([11, 11, 11], [88, 0, 200])).toBeCloseTo(2.11, 1);
});
describe.each(['light', 'dark'])('in the %s look', (look) => {
  test.each(PAGES)('%s', async (path) => {
    mockLook = look;
    await open(path);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1500);
    });
    expect(hardToRead()).toEqual([]);
  });
  test('what customers wrote about you, where you work', async () => {
    mockLook = look;
    await open(`/dashboard/work?at=${ADAEZE}`);
    await press('Notes about you, 2');
    await screen.findByLabelText(/^She kept our table when we ran late\./);
    expect(hardToRead()).toEqual([]);
  });
});
