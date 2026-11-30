import { deflateRawSync } from 'node:zlib';
import type { Page } from '@playwright/test';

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
 * worst case), at 4.5:1, or 3:1 for large text (≥24px, or ≥18.66px and bold).
 */
export async function contrastProblems(
  page: Page,
  scope = '.studio',
): Promise<string[]> {
  await settled(page);
  // A thumb sliding (220 ms) or fading would be measured mid-way: wait for every animation
  // that ends. An endless one (a pulse, a nudge) never finishes, so waiting on it would hang;
  // nor does one driven by scrolling (the header over the cover), which ends only on a scroll.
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
    const background = (el: Element): Rgba | null => {
      const scrim = el.closest('.studio-scrim');
      const layers: Rgba[] = [];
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
              layers.push(fill);
              break;
            }
          }
        }
        const cs = getComputedStyle(at);
        if (cs.backgroundImage !== 'none') return null; // an image: not measurable here
        const bg = parse(cs.backgroundColor);
        if (bg && bg[3] > 0) {
          layers.push(bg);
          if (bg[3] >= 0.999) break;
        }
      }
      let colour = base;
      for (const layer of layers.reverse()) colour = over(layer, colour);
      return colour;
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
      const bg = background(el);
      if (!fg || !bg) continue;
      const size = parseFloat(cs.fontSize);
      const large =
        size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
      const need = large ? 3 : 4.5;
      const got = ratio(over(fg, bg), bg);
      if (got < need - 0.01)
        out.push(
          `“${text.slice(0, 30)}” ${got.toFixed(2)} < ${need} (${cs.color} on ${bg.slice(0, 3).join(',')})`,
        );
    }
    return out;
  }, scope);
}
