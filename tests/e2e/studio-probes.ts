import { deflateRawSync } from 'node:zlib';
import { expect, test, type Frame, type Page } from '@playwright/test';
import { look } from './helpers';

/**
 * The ES modules the Studio specs use, loaded at run time (Playwright loads specs as CommonJS, so
 * they can't be imported statically; the same pattern as the database helpers).
 */
export async function studioModules() {
  const [contracts, arbitrary, pbt] = await Promise.all([
    import('../../packages/contracts/dist/index.js'),
    import('../../packages/contracts/test/support/studio-arbitrary.mjs'),
    import('../../packages/contracts/test/support/pbt.mjs'),
  ]);
  return { contracts, arbitrary, pbt };
}

/**
 * Sizes of the viewport, the styled page's root and every block, read in the page (what `settled`
 * and a failure's snapshot use). The root is `.studio`, or Classic's `.profile-page--studio`.
 */
export const readLayout = () => {
  const root = document.documentElement;
  const page = document.querySelector('.studio, .profile-page--studio');
  const blocks = [...document.querySelectorAll('.studio-block')].map(
    (block) => {
      const box = block.getBoundingClientRect();
      return {
        kind: block.getAttribute('data-kind'),
        client: block.clientWidth,
        scroll: block.scrollWidth,
        left: Math.round(box.left),
        right: Math.round(box.right),
      };
    },
  );
  return {
    innerWidth: window.innerWidth,
    clientWidth: root.clientWidth,
    scrollWidth: root.scrollWidth,
    visualViewport: window.visualViewport?.width ?? null,
    pageClient: page?.clientWidth ?? null,
    blocks,
  };
};

const frames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );

/**
 * After a viewport change, wait until the browser has applied it and the layout has stopped
 * moving, then measure. Two frames alone were not enough: on a busy machine a measurement (fast-check
 * seed -732091363, 16 Nov 2026) saw a row 272px wide holding content 288px wide, which no single
 * layout produces, and the failure screenshot showed the previous width. So wait for `innerWidth`
 * to equal the width Playwright set (the document agreeing, less a scrollbar), then for two
 * readings in a row of the same page and block sizes. Throws, with the last reading, if that does
 * not happen within `timeout`.
 */
export async function settled(page: Page, timeout = 10_000) {
  const want = page.viewportSize()?.width;
  const deadline = Date.now() + timeout;
  let previous = '';
  for (;;) {
    await frames(page);
    const read = await page.evaluate(readLayout);
    const applied =
      want === undefined ||
      (read.innerWidth === want &&
        read.clientWidth <= want &&
        want - read.clientWidth <= 24 &&
        (read.visualViewport === null ||
          Math.abs(read.visualViewport - want) <= 24));
    const signature = JSON.stringify([
      read.innerWidth,
      read.pageClient,
      read.blocks,
    ]);
    if (applied && signature === previous) return;
    previous = signature;
    if (Date.now() > deadline)
      throw new Error(
        `Layout did not settle at ${want ?? '?'}px within ${timeout}ms; last reading: ${JSON.stringify(read)}`,
      );
  }
}

/** A failure's attachment: the viewport, the page, and every block with the ones that overflow marked. */
export async function layoutSnapshot(page: Page) {
  const read = await page.evaluate(readLayout);
  return {
    requestedViewport: page.viewportSize(),
    ...read,
    overflowingBlocks: read.blocks.filter(
      (block) => block.scroll > block.client,
    ),
  };
}

/** A Studio document as the lab's `?doc=` parameter: deflate-raw, then base64url. */
export const encodeDoc = (doc: unknown) =>
  deflateRawSync(Buffer.from(JSON.stringify(doc))).toString('base64url');

/** Where a drawn ellipsis is never excused: names, amounts and Tip labels (Ruling V). */
export const NEVER_TRUNCATED =
  '.studio-name, .profile-name, .tm-amount-choice, .composer-submit, .tip-bar__button';

/**
 * Layout faults on a Studio page, as labels (empty when there are none): the page scrolls
 * sideways, or an element that clips (overflow not visible) holds more than it shows. TipMe's
 * cover is tested on its own and skipped.
 */
export async function geometryProblems(
  page: Page,
  // Classic renders today's page, whose root is `.profile-page` (spec §9.1).
  scope = '.studio',
): Promise<string[]> {
  await settled(page);
  return page.evaluate(
    ([scope, NEVER_TRUNCATED]) => {
      const out: string[] = [];
      const root = document.documentElement;
      if (root.scrollWidth > root.clientWidth)
        out.push(
          `page scrolls sideways (${root.scrollWidth} > ${root.clientWidth})`,
        );
      const studio = document.querySelector(scope);
      if (!studio) return [`no ${scope} on the page`];
      const label = (el: Element) =>
        `${el.tagName.toLowerCase()}${el.classList[0] ? `.${el.classList[0]}` : ''}`;
      for (const el of studio.querySelectorAll('*')) {
        if (
          el.closest('.studio-cover, .profile-cover') ||
          /^(INPUT|TEXTAREA|SELECT|OPTION)$/.test(el.tagName)
        )
          continue;
        const box = el.getBoundingClientRect();
        if (box.width <= 1 || box.height <= 1) continue; // visually hidden or empty
        const cs = getComputedStyle(el);
        // A style's photo strip scrolls sideways by design (Clear, §9.2): it is focusable, and its
        // own box must still fit the page, which the page check above proves.
        // A one-line ellipsis is a drawn truncation, not a fault, only where the markup opts in
        // with data-truncate (§9.10: the bar's name; link titles and handles). Never on a name, an
        // amount or a Tip label: clipping there is always reported (Ruling V).
        const ellipsis =
          el.matches('[data-truncate]') &&
          !el.closest(NEVER_TRUNCATED) &&
          cs.textOverflow === 'ellipsis' &&
          cs.whiteSpace === 'nowrap';
        if (
          cs.overflowX !== 'visible' &&
          el.scrollWidth > el.clientWidth + 1 &&
          !el.matches('[data-strip]') &&
          !ellipsis
        ) {
          // Name the widest thing inside, so a failure says what didn't fit.
          const widest = [...el.querySelectorAll('*')].reduce<
            [Element | null, number]
          >(
            (best, child) => {
              const w = child.getBoundingClientRect().width;
              return w > best[1] ? [child, w] : best;
            },
            [null, 0],
          );
          out.push(
            `${label(el)} overflows sideways (${el.scrollWidth} > ${el.clientWidth}; widest: ${widest[0] ? label(widest[0]) : '?'} ${Math.round(widest[1])})`,
          );
        }
        if (cs.overflowY === 'hidden' && el.scrollHeight > el.clientHeight + 1)
          out.push(
            `${label(el)} clips its content (${el.scrollHeight} > ${el.clientHeight})`,
          );
      }

      type Box = { left: number; top: number; right: number; bottom: number };
      // How far two boxes cross, in px each way (0 when they only touch).
      const cross = (a: Box, b: Box): [number, number] => [
        Math.min(a.right, b.right) - Math.max(a.left, b.left),
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top),
      ];
      const shown = (el: Element) => {
        const box = el.getBoundingClientRect();
        return box.width > 1 && box.height > 1;
      };

      // Blocks never overlap one another (Professional's card rules once laid text blocks over its
      // photos, Creator plan Task 4). Each block is a box of its own in its style's flow or grid.
      const blocks = [...studio.querySelectorAll('.studio-block')].filter(
        shown,
      );
      const blockLabel = (el: Element) =>
        `${label(el)}[${el.getAttribute('data-kind') ?? '?'}]`;
      for (let i = 0; i < blocks.length; i++)
        for (let j = i + 1; j < blocks.length; j++) {
          const [a, b] = [blocks[i]!, blocks[j]!];
          if (a.contains(b) || b.contains(a)) continue;
          const [x, y] = cross(
            a.getBoundingClientRect(),
            b.getBoundingClientRect(),
          );
          if (x > 1 && y > 1)
            out.push(
              `${blockLabel(a)} overlaps ${blockLabel(b)} (${Math.round(x)}×${Math.round(y)})`,
            );
        }

      // Text never lies over other text. Each text node's drawn lines, outside what is fixed or
      // sticky (the header and the sticky Tip bar ride over the page by design), the cover, and
      // what assistive tech alone reads.
      type Run = { el: Element; text: string; lines: Box[] };
      const runs: Run[] = [];
      // What a run is drawn through: it rides over the page (fixed or sticky), is faded out (a
      // label that swaps in), or is cut to the boxes of the ancestors that clip it (a closed
      // drawer still lays out its text, at no height).
      const drawnThrough = (el: Element) => {
        const clips: Box[] = [];
        let opacity = 1;
        for (let at: Element | null = el; at; at = at.parentElement) {
          const cs = getComputedStyle(at);
          if (
            at !== studio &&
            (cs.position === 'fixed' || cs.position === 'sticky')
          )
            return null;
          opacity *= Number(cs.opacity);
          if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible')
            clips.push(at.getBoundingClientRect());
          if (at === studio) break;
        }
        return opacity < 0.1 ? null : clips;
      };
      const clipTo = (line: Box, clips: Box[]): Box | null => {
        let box = line;
        for (const clip of clips) {
          box = {
            left: Math.max(box.left, clip.left),
            top: Math.max(box.top, clip.top),
            right: Math.min(box.right, clip.right),
            bottom: Math.min(box.bottom, clip.bottom),
          };
          if (box.right - box.left <= 1 || box.bottom - box.top <= 1)
            return null;
        }
        return box;
      };
      const walker = document.createTreeWalker(studio, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = node.textContent?.trim();
        const el = node.parentElement;
        if (
          !text ||
          !el ||
          el.closest(
            '.studio-cover, .profile-cover, .sr-only, [aria-hidden="true"]',
          ) ||
          // Hidden, faded out, or in a closed drawer (<details> keeps laying out its text).
          !el.checkVisibility({
            contentVisibilityAuto: true,
            opacityProperty: true,
            visibilityProperty: true,
          }) ||
          el.closest('details:not([open]) > :not(summary)')
        )
          continue;
        const clips = drawnThrough(el);
        if (!clips) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const lines = [...range.getClientRects()]
          .filter((r) => r.width > 1 && r.height > 1)
          .map((r) => clipTo(r, clips))
          .filter((r): r is Box => r !== null);
        if (lines.length > 0) runs.push({ el, text, lines });
      }
      const quoted = (text: string) => `“${text.slice(0, 20)}”`;
      for (let i = 0; i < runs.length; i++)
        for (let j = i + 1; j < runs.length; j++) {
          const [a, b] = [runs[i]!, runs[j]!];
          // One element's own runs, or a run and its parent's: lines of one block of text, whose
          // glyph boxes touch where the line height is tight.
          if (a.el === b.el || a.el.contains(b.el) || b.el.contains(a.el))
            continue;
          const hit = a.lines.some((p) =>
            b.lines.some((q) => {
              const [x, y] = cross(p, q);
              // Over 40% of the shorter line's height: more than glyph boxes grazing.
              return (
                x > 2 && y > 0.4 * Math.min(p.bottom - p.top, q.bottom - q.top)
              );
            }),
          );
          if (hit)
            out.push(`text ${quoted(a.text)} overlaps text ${quoted(b.text)}`);
        }

      // No text or quote block is set a word or so to a line because its column is no wider than
      // its widest word (the same fault: a grid track sized to min-content). Text and quote blocks
      // only, five words or more: a name whose long words each fill a line is not this, nor a short
      // detail in a list's narrow cell, a caption or a note (fast-check found each). Nor is a long
      // word filling a column as wide as the blocks get: the fault is a column under 200 px and
      // under half the room its section is given. Not watched, so not covered: events, services,
      // captions and links; quotes under five words; a paragraph with inline markup.
      for (const el of new Set(runs.map((run) => run.el))) {
        if (
          !el.closest(
            '.studio-block:is([data-kind="text"], [data-kind="quote"])',
          ) ||
          el.children.length > 0
        )
          continue;
        const words = (el.textContent ?? '').trim().split(/\s+/);
        if (words.length < 5) continue;
        const run = runs.find((r) => r.el === el)!;
        // Its lines: fragments whose tops are within 4 px share one.
        const lines = run.lines
          .map((line) => line.top)
          .sort((a, b) => a - b)
          .filter((top, k, all) => k === 0 || top - all[k - 1]! > 4).length;
        const box = el.getBoundingClientRect();
        // The room its section is given (a section may shrink to its blocks): the first box
        // around it that is drawn (a grid with display: contents has none).
        let room: Element =
          el.closest('.studio-blocks')?.parentElement ?? studio;
        while (room !== studio && room.getBoundingClientRect().width <= 1)
          room = room.parentElement ?? studio;
        const section = room.getBoundingClientRect().width;
        // Narrow outright, too: a word or two a line in a box 440 wide is a long word wrapping
        // (fast-check seed -602735424, a photo caption in Classic at 1024), not a column. This can
        // hide a real min-content column whose widest word (a long link) is over 200 px.
        if (
          lines >= 0.6 * words.length &&
          box.width < section / 2 &&
          box.width < 200
        )
          out.push(
            `${label(el)} is one word wide (${words.length} words on ${lines} lines, ${Math.round(box.width)} px)`,
          );
      }
      return out;
    },
    [scope, NEVER_TRUNCATED] as const,
  );
}

/**
 * Text that fails WCAG contrast on a Studio page: each text node's computed colour against the
 * first opaque background behind it (inside `.studio-scrim`, the scrim over a white photo, its
 * worst case), at 4.5:1, or 3:1 for large text (≥24px, or ≥18.66px and bold). Over a gradient
 * (Creator's Tip), against each colour stop, the worst deciding; over a photo, not measured.
 * `page` may be a frame (the editor's preview, ruling P-15): its layout is the page's to settle.
 */
export async function contrastProblems(
  page: Page | Frame,
  scope = '.studio',
): Promise<string[]> {
  if ('setViewportSize' in page) await settled(page);
  else await settled(page.page());
  // A thumb sliding (220 ms) or fading would be measured mid-way: wait for every animation
  // that ends. An endless one (a pulse, a nudge) never finishes, so waiting on it would hang;
  // nor does one driven by scrolling (the header over the cover), which ends only on a scroll.
  // In the editor's preview frame (inert, scaled, often off screen) the browser may hold an
  // animation where it is, so there the wait is capped at 3 s.
  const capped = await page.evaluate(
    (cap) =>
      Promise.race([
        Promise.all(
          document
            .getAnimations()
            .filter(
              (a) =>
                a.timeline instanceof DocumentTimeline &&
                a.effect?.getComputedTiming().iterations !== Infinity,
            )
            .map((a) => a.finished.catch(() => null)),
        ).then(() => false),
        ...(cap
          ? [new Promise<boolean>((done) => setTimeout(() => done(true), cap))]
          : []),
      ]),
    'setViewportSize' in page ? 0 : 3000,
  );
  // Named in the gate's output when it fires (review T8-M6): contrast is then read mid-animation.
  if (capped) {
    const line = `contrast in ${page.url()}: animations still running after the 3 s cap; read as they stood`;
    console.log(line);
    test.info().annotations.push({ type: 'frame wait cap', description: line });
  }
  return page.evaluate((scope) => {
    type Rgba = [number, number, number, number];
    const parse = (c: string): Rgba | null => {
      const m =
        /^rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)(?:,? \/? ?([\d.]+))?\)$/.exec(
          c,
        );
      return m
        ? [
            Number(m[1]),
            Number(m[2]),
            Number(m[3]),
            m[4] === undefined ? 1 : Number(m[4]),
          ]
        : null;
    };
    const over = (top: Rgba, under: Rgba): Rgba => [
      top[0] * top[3] + under[0] * (1 - top[3]),
      top[1] * top[3] + under[1] * (1 - top[3]),
      top[2] * top[3] + under[2] * (1 - top[3]),
      1,
    ];
    const lum = ([r, g, b]: Rgba) =>
      [r, g, b]
        .map((v) => v / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i]!, 0);
    const ratio = (a: Rgba, b: Rgba) => {
      const [x, y] = [lum(a), lum(b)];
      return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
    };
    /**
     * The colour stops of a `background-image` that is one opaque gradient (Creator's Tip), or
     * null for anything else drawn as an image: a photo, a colour space this parser doesn't read,
     * or a translucent layer such as the Pro badge's gloss, whose effect depends on where the text
     * sits in it, so its stops are not colours the text is read on. Not measurable here.
     */
    const gradientStops = (image: string): Rgba[] | null => {
      if (/url\(|image-set|lab\(|lch\(|hwb\(|color\(/.test(image)) return null;
      // One layer only: a comma outside brackets starts another.
      let depth = 0;
      for (const ch of image) {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        else if (ch === ',' && depth === 0) return null;
      }
      if (!/gradient\(/.test(image)) return null;
      const stops = (image.match(/rgba?\([^)]*\)/g) ?? []).map(parse);
      return stops.length > 0 && stops.every((c) => c !== null && c[3] >= 0.999)
        ? (stops as Rgba[])
        : null;
    };
    // Each layer behind the text is one colour, or a gradient's stops (any one of which the text
    // may sit on): the result is every colour the text may be read on.
    const background = (el: Element): Rgba[] | null => {
      const scrim = el.closest('.studio-scrim');
      const layers: Rgba[][] = [];
      let base: Rgba = [255, 255, 255, 1];
      for (let at: Element | null = el; at; at = at.parentElement) {
        // The scrim's worst case is black at 62% over a white photo. A tag or card inside the
        // scrim has its own fill, found before this.
        if (at === scrim) {
          base = [97, 97, 97, 1];
          break;
        }
        // A solid `::before` that an ancestor positions under the element is the surface the text
        // is read on (Clear's selected amount sits on the segmented control's `::before` thumb,
        // while its own span and the track are other colours). `getBoundingClientRect` can't
        // measure a pseudo-element, so its box comes from the resolved left, top, size and
        // translate of an absolutely positioned one.
        if (at !== el) {
          const pseudo = getComputedStyle(at, '::before');
          const fill = parse(pseudo.backgroundColor);
          // Only a pseudo-element that is really painted: Chromium reports the background of an
          // invisible one (Clear's thumb is opacity 0 while no amount is selected) as if it showed.
          let opacity = Number(pseudo.opacity);
          for (let up: Element | null = at; up; up = up.parentElement)
            opacity *= Number(getComputedStyle(up).opacity);
          const px = (v: string) =>
            /^-?[\d.]+px$/.test(v) ? parseFloat(v) : null;
          const [pl, pt, pw, ph] = [
            px(pseudo.left),
            px(pseudo.top),
            px(pseudo.width),
            px(pseudo.height),
          ];
          if (
            pseudo.content !== 'none' &&
            pseudo.display !== 'none' &&
            pseudo.visibility !== 'hidden' &&
            opacity >= 0.999 &&
            pseudo.position === 'absolute' &&
            pseudo.backgroundImage === 'none' &&
            fill &&
            fill[3] >= 0.999 &&
            pl !== null &&
            pt !== null &&
            pw !== null &&
            ph !== null
          ) {
            const host = at.getBoundingClientRect();
            const move = new DOMMatrixReadOnly(
              pseudo.transform === 'none' ? undefined : pseudo.transform,
            );
            const left = host.left + pl + move.m41;
            const top = host.top + pt + move.m42;
            const box = el.getBoundingClientRect();
            const cx = box.left + box.width / 2;
            const cy = box.top + box.height / 2;
            if (
              cx >= left - 1 &&
              cx <= left + pw + 1 &&
              cy >= top - 1 &&
              cy <= top + ph + 1
            ) {
              layers.push([fill]);
              break;
            }
          }
        }
        const cs = getComputedStyle(at);
        if (cs.backgroundImage !== 'none') {
          const stops = gradientStops(cs.backgroundImage);
          if (!stops) return null;
          // Opaque: it hides the element's own colour and everything under it.
          layers.push(stops);
          break;
        }
        const bg = parse(cs.backgroundColor);
        if (bg && bg[3] > 0) {
          layers.push([bg]);
          if (bg[3] >= 0.999) break;
        }
      }
      let colours: Rgba[] = [base];
      for (const layer of layers.reverse())
        colours = colours.flatMap((under) => layer.map((c) => over(c, under)));
      return colours;
    };
    const out: string[] = [];
    const studio = document.querySelector(scope);
    if (!studio) return [`no ${scope} on the page`];
    const walker = document.createTreeWalker(studio, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      const el = node.parentElement;
      if (
        !text ||
        !el ||
        el.closest(
          '.studio-cover, .profile-cover, .sr-only, [aria-hidden="true"]',
        )
      )
        continue;
      const box = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (
        box.width <= 1 ||
        box.height <= 1 ||
        cs.visibility !== 'visible' ||
        Number(cs.opacity) < 0.1
      )
        continue;
      const fg = parse(cs.color);
      const bgs = background(el);
      if (!fg || !bgs) continue;
      const size = parseFloat(cs.fontSize);
      const large =
        size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
      const need = large ? 3 : 4.5;
      // On a gradient the worst stop decides.
      const [got, bg] = bgs
        .map((b) => [ratio(over(fg, b), b), b] as const)
        .reduce((worst, next) => (next[0] < worst[0] ? next : worst));
      if (got < need - 0.01)
        out.push(
          `“${text.slice(0, 30)}” ${got.toFixed(2)} < ${need} (${cs.color} on ${bg.slice(0, 3).join(',')})`,
        );
    }
    return out;
  }, scope);
}

// ---------------------------------------------------------------------------------------------
// The owner's four design tests (28 Nov 2026; templates spec §13, plan Task 3): contrast,
// visibility, smoothness and fluidity, each defined so a test can fail it.

/** A Studio page's root: `.studio`, or Classic's `.profile-page`. */
const rootOf = async (page: Page) =>
  (await page.locator('.studio').count()) > 0 ? '.studio' : '.profile-page';

/** Open `url` and wait for the page's root and its fonts. */
async function openPage(page: Page, url: string) {
  await page.goto(url);
  await page.locator('.studio, .profile-page').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Skips the running test outside Chromium (the nightly WebKit run): interaction latency is
 * measured with the CPU throttled through the Chromium DevTools protocol, and from Event Timing
 * entries WebKit doesn't record the same way, so a WebKit number would hold nothing to the budget.
 */
function chromiumMeasuresOnly(page: Page) {
  test.skip(
    page.context().browser()?.browserType().name() !== 'chromium',
    'INP and CPU throttling are measured through Chromium-only APIs',
  );
}

/** CPU throttling (4x, a mid-range phone) for what `run` does, as tests/e2e-perf/lcp.spec.ts. */
async function throttled<T>(page: Page, run: () => Promise<T>): Promise<T> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  try {
    return await run();
  } finally {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    await cdp.detach();
  }
}

/** The middle value of `values` (the mean of the middle two for an even count). */
export function median(values: readonly number[]): number {
  if (values.length === 0) throw new Error('median: no values');
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * `act`'s latency `samples` times (ruling T4-e: one throttled sample is noisy), with `reset`
 * returning the page to the state `act` started from before every sample after the first, so
 * each sample measures the same interaction. Without `reset`, `act` repeats on the same page
 * (fit only for an action that leaves the page as it found it).
 */
export async function interactionSamples(
  page: Page,
  act: () => Promise<void>,
  {
    samples = 3,
    reset,
  }: { samples?: number; reset?: () => Promise<void> } = {},
): Promise<number[]> {
  chromiumMeasuresOnly(page);
  const out: number[] = [];
  for (let i = 0; i < samples; i += 1) {
    if (i > 0 && reset) await reset();
    out.push(await oneInteraction(page, act));
  }
  return out;
}

/**
 * The interaction latency INP counts for `act`, the median of 3 samples (ruling T4-e; see
 * `interactionSamples` for `reset`). The budget it is held to doesn't change.
 */
export async function interactionLatency(
  page: Page,
  act: () => Promise<void>,
  opts: { samples?: number; reset?: () => Promise<void> } = {},
): Promise<number> {
  return median(await interactionSamples(page, act, opts));
}

/**
 * The slowest interaction `act` makes, in ms, as INP counts it: the longest Event Timing entry
 * with an interaction id, under 4x CPU throttling. 0 when every entry was under the API's 16 ms
 * floor. Throws if `act` made no interaction at all, so a missed click can't pass as fast.
 */
async function oneInteraction(
  page: Page,
  act: () => Promise<void>,
): Promise<number> {
  type Probe = { durations: number[]; observer?: PerformanceObserver };
  const counts = () =>
    page.evaluate(() =>
      ['pointerdown', 'pointerup', 'click', 'keydown', 'keyup'].reduce(
        (sum, type) => sum + (performance.eventCounts.get(type) ?? 0),
        0,
      ),
    );
  await page.evaluate(() => {
    const w = window as unknown as { tmInp?: Probe };
    w.tmInp?.observer?.disconnect();
    const probe: Probe = { durations: [] };
    probe.observer = new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & {
        interactionId?: number;
      })[])
        if (e.interactionId) probe.durations.push(e.duration);
    });
    probe.observer.observe({
      type: 'event',
      durationThreshold: 16,
      buffered: false,
    } as PerformanceObserverInit);
    w.tmInp = probe;
  });
  const before = await counts();
  await throttled(page, async () => {
    await act();
    // Entries are delivered after the next paint: wait for two frames and a beat.
    await page.evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => setTimeout(done, 250)),
          ),
        ),
    );
  });
  if ((await counts()) === before)
    throw new Error('interactionLatency: the action made no interaction');
  return page.evaluate(() => {
    const probe = (window as unknown as { tmInp: Probe }).tmInp;
    probe.observer?.disconnect();
    return Math.max(0, ...probe.durations);
  });
}

/**
 * Every property the page animates or transitions that is not a transform or opacity (spec §13:
 * "only transform and opacity animate"), as "<property> (<where>)". Read where motion is allowed
 * (reduced motion sets every transition to 0s). `translate`, `scale` and `rotate` are
 * transforms; `visibility` is a step, not motion (the sticky bar shows with it, as C/P's test allows).
 */
export async function animatedProperties(
  page: Page,
  root?: string,
): Promise<string[]> {
  const scope = root ?? (await rootOf(page));
  return page.evaluate((scope) => {
    const allowed = [
      'transform',
      'translate',
      'scale',
      'rotate',
      'opacity',
      'visibility',
    ];
    const root = document.querySelector(scope);
    if (!root) return [`no ${scope} on the page`];
    const out = new Set<string>();
    const where = (el: Element) =>
      `${el.tagName.toLowerCase()}${el.classList[0] ? `.${el.classList[0]}` : ''}`;
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const cs = getComputedStyle(el);
      const durations = cs.transitionDuration.split(',');
      cs.transitionProperty.split(',').forEach((p, i) => {
        const d = durations[i % durations.length]!;
        const property = p.trim();
        if (
          property !== 'none' &&
          parseFloat(d) >= 0.001 &&
          !allowed.includes(property)
        )
          out.add(`${property} (${where(el)})`);
      });
    }
    for (const a of document.getAnimations()) {
      const effect = a.effect as KeyframeEffect | null;
      const target = effect?.target;
      if (!target || !(target === root || root.contains(target))) continue;
      for (const k of effect.getKeyframes())
        for (const p of Object.keys(k))
          if (
            !['offset', 'easing', 'composite', 'computedOffset'].includes(p) &&
            !allowed.includes(p)
          )
            out.add(
              `${p} (${a instanceof CSSAnimation ? a.animationName : where(target)})`,
            );
    }
    return [...out];
  }, scope);
}

/** Content that runs past the screen's edge: the page scrolls sideways, or an element in the root
 * reaches past the viewport where nothing inside the root clips it (only `main`'s safety clip
 * would hide it: lost content). A strip that scrolls by design ([data-strip]) holds its own. */
const overflowProblems = (page: Page, scope: string) =>
  page.evaluate((scope) => {
    const out: string[] = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > doc.clientWidth)
      out.push(
        `page scrolls sideways (${doc.scrollWidth} > ${doc.clientWidth})`,
      );
    const root = document.querySelector(scope);
    if (!root) return [`no ${scope} on the page`];
    const edge = doc.clientWidth;
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (el.closest('[data-strip]') && !el.matches('[data-strip]')) continue;
      const box = el.getBoundingClientRect();
      if (box.width <= 1 || box.height <= 1) continue;
      let left = box.left;
      let right = box.right;
      for (let at = el.parentElement; at; at = at.parentElement) {
        const cs = getComputedStyle(at);
        if (cs.overflowX !== 'visible') {
          const clip = at.getBoundingClientRect();
          left = Math.max(left, clip.left);
          right = Math.min(right, clip.right);
        }
        if (at === root) break;
      }
      if (right > edge + 1 || left < -1)
        out.push(
          `${el.tagName.toLowerCase()}${el.classList[0] ? `.${el.classList[0]}` : ''} runs past the screen (${Math.round(left)} to ${Math.round(right)} of ${edge})`,
        );
    }
    return out;
  }, scope);

/** A tip page's targets: icons, rows, "Powered by tipme", the amount chips and the Tip. */
const STUDIO_TARGETS =
  '.studio-icon, .studio-link, .studio-powered, .studio-tip .tm-amount-choice > span, .studio-tip .composer-submit';

/** Targets under 44 × 44 among `selector`'s (a tip page's, by default). */
const smallTargets = (page: Page, selector = STUDIO_TARGETS) =>
  page.evaluate(
    (selector) =>
      [...document.querySelectorAll(selector)]
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { el, w: r.width, h: r.height };
        })
        .filter((r) => r.w > 0 && (r.w < 44 || r.h < 44))
        .map(
          (r) =>
            `${r.el.classList[0] ?? r.el.tagName} is ${Math.round(r.w)}×${Math.round(r.h)}, under 44×44`,
        ),
    selector,
  );

/**
 * Under forced colours, the Tip, the rows, the amount chips and the row glyph discs
 * ([data-glyph]) each keep a drawn edge: a border or outline at least 1 px wide, in a colour that
 * differs from the background it is drawn on.
 */
type EdgePart = [name: string, selector: string, required?: boolean];
const FORCED_EDGES: EdgePart[] = [
  ['Tip', '.studio-tip .composer-submit'],
  ['row', '.studio-link'],
  ['chip', '.studio-tip .tm-amount-choice > span'],
  ['glyph disc', '[data-glyph]'],
];
const forcedEdgeProblems = (page: Page, edges: EdgePart[] = FORCED_EDGES) =>
  page.evaluate((parts) => {
    const out: string[] = [];
    const probe = document.createElement('span');
    probe.style.backgroundColor = 'Canvas';
    document.body.append(probe);
    const canvas = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const clear = (c: string) => /^transparent$|^rgba\(.*,\s*0\)$/.test(c);
    for (const [name, selector, required] of parts) {
      const els = [...document.querySelectorAll(selector)].filter(
        (el) => el.getBoundingClientRect().width > 0,
      );
      // The Tip and the chips are on every template page; rows and glyph discs may not be. A
      // surface's parts say whether they must be there.
      if (els.length === 0 && (required ?? (name === 'Tip' || name === 'chip')))
        out.push(`no ${name} on the page`);
      for (const el of els) {
        const cs = getComputedStyle(el);
        const behind = clear(cs.backgroundColor) ? canvas : cs.backgroundColor;
        const drawn = (style: string, width: string, colour: string) =>
          style !== 'none' &&
          style !== 'hidden' &&
          parseFloat(width) >= 1 &&
          !clear(colour) &&
          colour !== behind;
        if (
          !drawn(cs.borderTopStyle, cs.borderTopWidth, cs.borderTopColor) &&
          !drawn(cs.outlineStyle, cs.outlineWidth, cs.outlineColor)
        )
          out.push(
            `a ${name} (${el.className}) has no edge under forced colours`,
          );
      }
    }
    return out;
  }, edges);

/**
 * A labelled row (`[data-label]`) whose label has a glyph (contracts `LINK_LABELS`) shows that
 * glyph's disc, drawn (templates spec §8.3; Task 3 review, carried to Task 5): a page that should
 * show glyph discs and has none fails here, so the forced-colours edge check can't pass on a page
 * that lost its discs.
 */
export async function glyphDiscProblems(page: Page): Promise<string[]> {
  const { contracts } = await studioModules();
  const glyphOf: Record<string, string> = Object.fromEntries(
    Object.entries(
      contracts.LINK_LABELS as Record<string, { glyph?: string }>,
    ).flatMap(([label, { glyph }]) => (glyph ? [[label, glyph]] : [])),
  );
  return page.evaluate((glyphOf) => {
    const out: string[] = [];
    const rows = [
      ...document.querySelectorAll<HTMLElement>('.studio-link[data-label]'),
    ].filter((row) => row.getBoundingClientRect().width > 0);
    const want = rows.filter((row) => glyphOf[row.dataset.label!]);
    const discs = [...document.querySelectorAll('[data-glyph]')].filter(
      (el) => el.getBoundingClientRect().width > 0,
    );
    if (want.length > 0 && discs.length === 0)
      out.push(
        `no glyph disc on the page (${want.length} labelled rows want one)`,
      );
    for (const row of want) {
      const glyph = glyphOf[row.dataset.label!]!;
      const disc = row.querySelector(`[data-glyph="${glyph}"]`);
      const svg = disc?.querySelector('svg')?.getBoundingClientRect();
      if (!disc || !svg || svg.width < 1 || svg.height < 1)
        out.push(`the ${row.dataset.label} row shows no ${glyph} glyph`);
    }
    return out;
  }, glyphOf);
}

/** Total layout shift (excluding shifts after input, as CLS) and shift inside the Tip (all). */
/**
 * `scope` (a surface's, ruling P-15; T8-I2): a shift counts toward CLS when any of its sources is
 * inside the scope or contains it (a moving parent carries the surface with it). Shifts elsewhere
 * on the page (the site's footer) are not charged to the part under test, but `page` keeps the
 * whole page's figure so the gate can print it.
 */
const SHIFT_PROBE = (scope: string | null) => {
  const w = window as unknown as {
    tmShift?: { cls: number; page: number; tip: number };
  };
  if (w.tmShift) return;
  const shift = { cls: 0, page: 0, tip: 0 };
  w.tmShift = shift;
  const inside = (s: { node?: Node | null }, selector: string) =>
    s.node?.parentElement?.closest(selector) ||
    (s.node instanceof Element && s.node.closest(selector));
  const holds = (s: { node?: Node | null }, selector: string) => {
    const el = document.querySelector(selector);
    return !!el && !!s.node && s.node !== el && s.node.contains(el);
  };
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as (PerformanceEntry & {
      value: number;
      hadRecentInput: boolean;
      sources?: { node?: Node | null }[];
    })[]) {
      if (!e.hadRecentInput) shift.page += e.value;
      if (
        !e.hadRecentInput &&
        (!scope || e.sources?.some((s) => inside(s, scope) || holds(s, scope)))
      )
        shift.cls += e.value;
      if (
        e.sources?.some(
          (s) =>
            s.node?.parentElement?.closest('.studio-tip') ||
            (s.node instanceof Element && s.node.closest('.studio-tip')),
        )
      )
        shift.tip += e.value;
    }
  }).observe({ type: 'layout-shift', buffered: true });
};
const readShift = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          tmShift: { cls: number; page: number; tip: number };
        }
      ).tmShift,
  );

/**
 * The C/P 195 px Tip check (a 390 phone at 200% zoom; ruling P-12): the Tip may wrap there, but
 * nothing in it runs outside the button or off the screen, and the page doesn't scroll sideways.
 */
const tipClipProblems = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > doc.clientWidth)
      out.push(
        `page scrolls sideways (${doc.scrollWidth} > ${doc.clientWidth})`,
      );
    const button = document.querySelector('.studio-tip .composer-submit');
    if (!button) return [...out, 'no Tip on the page'];
    const box = button.getBoundingClientRect();
    for (const el of [button, ...button.querySelectorAll('*')]) {
      const r = el.getBoundingClientRect();
      if (
        r.width > 0 &&
        (r.left < box.left - 0.5 ||
          r.right > box.right + 0.5 ||
          r.right > doc.clientWidth + 0.5 ||
          el.scrollWidth > el.clientWidth + 1)
      )
        out.push(
          `the Tip's ${el.getAttribute('class') ?? el.tagName} is clipped or runs off`,
        );
    }
    return out;
  });

/**
 * What the page comes to rest on, part by part: each element drawn in the root (visible, not
 * faded out) with its box (rounded to the half pixel) and the opacity it shows at. Compared rather than screenshots,
 * which differ in antialiasing alone when a finished animation leaves text on its own layer.
 */
const restingScreen = (page: Page, scope: string) =>
  page.evaluate((scope) => {
    const root = document.querySelector(scope);
    if (!root) return [`no ${scope} on the page`];
    const half = (n: number) => Math.round(n * 2) / 2;
    const out: string[] = [];
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) continue;
      let opacity = 1;
      for (let at: Element | null = el; at; at = at.parentElement)
        opacity *= Number(getComputedStyle(at).opacity);
      // Not drawn (the sticky bar waits hidden, wherever it is parked): not on the screen.
      if (opacity < 0.01 || getComputedStyle(el).visibility !== 'visible')
        continue;
      out.push(
        `${el.tagName.toLowerCase()}${el.classList[0] ? `.${el.classList[0]}` : ''} ${half(r.left)},${half(r.top)} ${half(r.width)}×${half(r.height)} ${opacity.toFixed(2)}`,
      );
    }
    return out;
  }, scope);

/** Wait for every finite animation to end and the layout to settle. */
async function stillPage(page: Page) {
  await page.waitForFunction(() =>
    [...document.images].every((i) => i.loading === 'lazy' || i.complete),
  );
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(
          (a) =>
            a.timeline instanceof DocumentTimeline &&
            a.effect?.getComputedTiming().iterations !== Infinity,
        )
        .map((a) => a.finished.catch(() => null)),
    ),
  );
  await settled(page);
}

/**
 * The owner's four design tests on the page at `url` (spec §13; plan Task 3). Each list is empty
 * when its test passes; otherwise it names what failed and where.
 * - contrast: `contrastProblems` with the system set to light, then dark.
 * - visibility: `geometryProblems`, 44 px targets and `glyphDiscProblems` at 320, 390 and 430; under
 *   forced colours the Tip, rows, chips and glyph discs keep an edge, and the discs still show; 200% zoom (640 × 400 at device scale 2) reflows
 *   with nothing run off or clipped; and the C/P 195 px Tip check (ruling P-12: the Tip may wrap
 *   there, nothing may clip).
 * - smoothness, CPU throttled 4x: CLS under 0.1 on load and through the interactions, and none
 *   inside the Tip; INP under 200 ms for an amount chip, the Tip and each of `opts.actions` (the
 *   median of 3 samples, each on a fresh load, ruling T4-e); only
 *   transform and opacity animate; with reduced motion the final screen is the same.
 * - fluidity: nothing runs past the screen at 320, 360, 390, 430, 768, 1024, 1280 and 1440 (or
 *   `opts.widths`).
 * Starting a tip is held (its requests never answered), so no tip is made. Leaves the page at
 * 1440 wide with the media settings reset.
 *
 * In WebKit (the nightly run) the parts that need Chromium are left out, each noted on the test:
 * forced colours (WebKit has none), the 200% zoom and the throttled smoothness (both through the
 * DevTools protocol; CLS also needs Layout Instability entries WebKit doesn't record). Contrast,
 * the rest of visibility, the reduced-motion screen and fluidity run in both.
 */
/**
 * designTests found nothing: visibility, smoothness and fluidity always; contrast (colours, the same
 * family as axe's colour checks) only when TIPME_UI_CHECKS=enforce (look() in ./helpers).
 */
export async function expectDesignTestsClean(
  result: Awaited<ReturnType<typeof designTests>>,
) {
  const { contrast, ...rest } = result;
  const all = JSON.stringify(result, null, 1);
  expect(rest, all).toEqual({ visibility: [], smoothness: [], fluidity: [] });
  await look(() => expect(contrast, all).toEqual([]));
}

export async function designTests(
  page: Page,
  url: string,
  opts: {
    widths?: number[];
    actions?: ((page: Page) => Promise<void>)[];
    /**
     * A page that isn't a tip page (the editor, setup; ruling P-15): the four tests run on `scope`
     * (what the task changed) in place of the page's root, the chip and Tip presses and the 195
     * Tip check are left out (there is no Tip), `targets` must be 44 × 44 and `forced` keep an
     * edge under forced colours, contrast is read in the chrome and inside `frame` (the live
     * preview's page), and CLS counts the shifts that move something inside `scope`.
     */
    surface?: {
      scope: string;
      targets: string;
      forced: EdgePart[];
      frame?: string;
      /**
       * How to arrive at the surface, where a URL alone doesn't (setup's done screen sits after
       * three steps in one page's state): it replaces `page.goto(url)` on every load.
       */
      reach?: (page: Page) => Promise<void>;
    };
  } = {},
): Promise<{
  contrast: string[];
  visibility: string[];
  smoothness: string[];
  fluidity: string[];
}> {
  const chromium =
    page.context().browser()?.browserType().name() === 'chromium';
  /** True in Chromium; elsewhere notes on the test that `part` was left out, and why. */
  const chromiumOnly = (part: string) => {
    if (!chromium)
      test.info().annotations.push({
        type: 'designTests',
        description: `${part}: Chromium only`,
      });
    return chromium;
  };
  const contrast: string[] = [];
  const visibility: string[] = [];
  const smoothness: string[] = [];
  const fluidity: string[] = [];
  const at = (where: string, problems: string[]) =>
    problems.map((p) => `${where}: ${p}`);
  const surface = opts.surface;
  const open = surface
    ? async (page: Page, url: string) => {
        if (surface.reach) await surface.reach(page);
        else await page.goto(url);
        await page.locator(surface.scope).first().waitFor();
        await page.evaluate(() => document.fonts.ready);
      }
    : openPage;
  const rootFor = async (page: Page) =>
    surface ? surface.scope : rootOf(page);
  await page.addInitScript(SHIFT_PROBE, surface?.scope ?? null);
  const reset = () =>
    page.emulateMedia({
      colorScheme: 'light',
      forcedColors: 'none',
      reducedMotion: 'reduce',
    });

  // Contrast, with the system light and dark (an `auto` page follows it).
  await page.setViewportSize({ width: 390, height: 844 });
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await open(page, url);
    const scope = await rootFor(page);
    contrast.push(...at(scheme, await contrastProblems(page, scope)));
    if (surface?.frame) {
      const frame = await (
        await page.locator(surface.frame).first().elementHandle()
      )?.contentFrame();
      if (!frame) contrast.push(`${scheme}: no ${surface.frame} on the page`);
      else {
        await frame.locator('.studio, .profile-page').first().waitFor();
        await frame.evaluate(() => document.fonts.ready);
        contrast.push(
          ...at(
            `${scheme} preview`,
            await contrastProblems(
              frame,
              (await frame.locator('.studio').count()) > 0
                ? '.studio'
                : '.profile-page',
            ),
          ),
        );
      }
    }
  }
  await reset();

  // Visibility: geometry and targets at 320, 390 and 430.
  await open(page, url);
  const scope = await rootFor(page);
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    visibility.push(
      ...at(`${width}`, await geometryProblems(page, scope)),
      ...at(
        `${width}`,
        await smallTargets(page, surface?.targets ?? STUDIO_TARGETS),
      ),
      ...at(`${width}`, await glyphDiscProblems(page)),
    );
  }
  // Forced colours.
  if (chromiumOnly('forced colours (WebKit has no forced-colours mode)')) {
    await page.emulateMedia({ forcedColors: 'active' });
    await open(page, url);
    visibility.push(
      ...at(
        'forced colours',
        await forcedEdgeProblems(page, surface?.forced ?? FORCED_EDGES),
      ),
      ...at('forced colours', await glyphDiscProblems(page)),
    );
    await reset();
  }
  // 200% zoom: a 1280 screen at 640 CSS px, device scale 2; and the C/P 195 px page.
  if (chromiumOnly('200% zoom (DevTools protocol)')) {
    await page.setViewportSize({ width: 640, height: 400 });
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: 640,
        height: 400,
        deviceScaleFactor: 2,
        mobile: false,
      });
      await open(page, url);
      visibility.push(
        ...at('200% zoom', await overflowProblems(page, scope)),
        ...at('200% zoom', await geometryProblems(page, scope)),
      );
    } finally {
      await cdp.send('Emulation.clearDeviceMetricsOverride');
      await cdp.detach();
    }
  }
  // The C/P 195 px Tip check: a tip page's (ruling P-12).
  if (!surface) {
    await page.setViewportSize({ width: 195, height: 422 });
    await openPage(page, url);
    visibility.push(
      ...at('195', await geometryProblems(page, scope)),
      ...at('195', await tipClipProblems(page)),
    );
  }

  // Smoothness, with motion allowed and the CPU throttled.
  if (
    chromiumOnly(
      'smoothness: throttled INP, CLS and animated properties (DevTools protocol, Layout Instability)',
    )
  ) {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize({ width: 390, height: 844 });
    await throttled(page, async () => {
      await open(page, url);
      await stillPage(page);
    });
    smoothness.push(
      ...(await animatedProperties(page, scope)).map((p) => `animates ${p}`),
    );
    // Hold the tip's start: the Tip shows its busy state and no tip is made.
    const hold = () => undefined;
    await page.route('**/v1/tip-quotes', hold);
    await page.route('**/v1/tip-intents', hold);
    try {
      const chip = page.locator('.studio-tip .tm-amount-choice').first();
      const tip = page.locator('.studio-tip .composer-submit').first();
      const presses: [string, (page: Page) => Promise<void>][] = [
        ...(surface
          ? []
          : ([
              ['an amount chip', () => chip.click()],
              ['the Tip', () => tip.click()],
            ] as [string, (page: Page) => Promise<void>][])),
        ...(opts.actions ?? []).map(
          (act, i) => [`action ${i + 1}`, act] as [string, typeof act],
        ),
      ];
      // Each press is sampled 3 times, each on a fresh load (the Tip's start is held, so a pressed
      // Tip stays busy): the median is held to the budget (ruling T4-e). The layout shift is read
      // on every load before it goes, the worst kept.
      const shift = { cls: 0, page: 0, tip: 0 };
      const noteShift = async () => {
        const read = await readShift(page);
        shift.cls = Math.max(shift.cls, read.cls);
        shift.page = Math.max(shift.page, read.page);
        shift.tip = Math.max(shift.tip, read.tip);
      };
      const fresh = async () => {
        await noteShift();
        await throttled(page, async () => {
          await open(page, url);
          await stillPage(page);
        });
      };
      for (const [i, [name, act]] of presses.entries()) {
        if (i > 0) await fresh();
        const samples = await interactionSamples(page, () => act(page), {
          reset: fresh,
        });
        const ms = median(samples);
        if (ms >= 200)
          smoothness.push(
            `${name} took ${Math.round(ms)} ms (median of ${samples.map(Math.round).join(', ')}; INP budget 200)`,
          );
      }
      await noteShift();
      // A surface's gate holds its own CLS to the budget and prints the whole page's beside it.
      const pageFigure = surface
        ? `; page CLS ${shift.page.toFixed(3)} (whole page, at 390)`
        : '';
      if (surface) {
        const line = `designTests ${surface.scope}: CLS ${shift.cls.toFixed(3)} in scope${pageFigure}`;
        console.log(line);
        test.info().annotations.push({ type: 'page CLS', description: line });
      }
      if (shift.cls >= 0.1)
        smoothness.push(
          `CLS ${shift.cls.toFixed(3)}${surface ? ` in ${surface.scope}${pageFigure}` : ''} (budget 0.1)`,
        );
      if (shift.tip > 0)
        smoothness.push(`the Tip shifts its layout (${shift.tip.toFixed(4)})`);
    } finally {
      await page.unroute('**/v1/tip-quotes', hold);
      await page.unroute('**/v1/tip-intents', hold);
    }
  }
  // Reduced motion: the screen each motion setting comes to rest on is the same.
  const screens: string[][] = [];
  for (const motion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion: motion });
    await open(page, url);
    await stillPage(page);
    screens.push(await restingScreen(page, scope));
  }
  const [moving, still] = screens as [string[], string[]];
  const first = moving.findIndex((part, i) => part !== still[i]);
  if (first >= 0 || moving.length !== still.length)
    smoothness.push(
      `with reduced motion the final screen differs: ${moving[first] ?? 'nothing'} becomes ${still[first < 0 ? moving.length : first] ?? 'nothing'}`,
    );
  await reset();

  // Fluidity.
  await open(page, url);
  for (const width of opts.widths ?? [
    320, 360, 390, 430, 768, 1024, 1280, 1440,
  ]) {
    await page.setViewportSize({ width, height: 900 });
    await settled(page);
    fluidity.push(...at(`${width}`, await overflowProblems(page, scope)));
  }
  return { contrast, visibility, smoothness, fluidity };
}
