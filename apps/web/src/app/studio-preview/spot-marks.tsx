'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { spotSelector, type PreviewSpot } from './preview-message';
import './spot-marks.css';

interface Box {
  key: string;
  ns: number[];
  top: number;
  left: number;
  width: number;
  height: number;
  /** Where the numbers sit, from the mark's corner: over the corner, kept on the page. */
  badgeX: number;
  badgeY: number;
}

/** The first of the matches the page shows (Signboard draws its first section twice, one hidden). */
function shown(selector: string): Element | null {
  for (const el of document.querySelectorAll(selector))
    if (el.getClientRects().length > 0) return el;
  return null;
}

/** The part of `el` its sideways strip shows (a gallery scrolls sideways on a phone), or null. */
function visibleRect(el: Element): DOMRect | null {
  const r = el.getBoundingClientRect();
  const strip = el.closest('[data-strip]');
  const clip = strip?.getBoundingClientRect();
  const left = Math.max(r.left, clip?.left ?? 0, 0);
  const right = Math.min(
    r.right,
    clip?.right ?? Infinity,
    document.documentElement.clientWidth,
  );
  if (right - left < 1) return null;
  return new DOMRect(left, r.top, right - left, r.height);
}

const reduced = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The design check's spots on the preview (design 2026-12-01-studio-check-spots): each spot an
 * outline and its number, the numbers the Check tab shows. A black and a white ring, so one of the
 * two keeps at least 4.5:1 against any page colour (any colour has 4.58:1 with black or white), in
 * every style and mode; forced colours leave them as they are. `scale` is the frame's, so the
 * rings and badges keep their size on screen. "Show me" (`go`) scrolls the page, and a photo strip
 * sideways, to the spot and pulses its outline twice (not with reduced motion). Drawn in a layer
 * over the page, so the page's own markup is untouched; it follows the page as it changes.
 */
export function SpotMarks({
  spots,
  scale,
  go,
  version,
}: {
  spots: PreviewSpot[];
  scale: number;
  go: { spot: PreviewSpot; round: number } | null;
  /** Changes with every draft drawn, so the marks are placed again. */
  version: unknown;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const k = scale > 0 ? Math.min(4, 1 / scale) : 1;

  useLayoutEffect(() => {
    let frame = 0;
    const measure = () => {
      const origin = layer.current?.getBoundingClientRect();
      if (!origin) return;
      const found = new Map<Element, number[]>();
      for (const spot of spots) {
        const el = shown(spotSelector(spot));
        if (!el) continue;
        found.set(el, [...(found.get(el) ?? []), spot.n]);
      }
      const next: Box[] = [];
      // The page's top left corner, in the layer's coordinates.
      const pageLeft = -window.scrollX - origin.left;
      const pageTop = -window.scrollY - origin.top;
      // A spot that runs to the page's edge (a full-bleed cover) is marked just inside it, so
      // its rings show on every side.
      const ring = 5 * k;
      const pageRight = pageLeft + document.documentElement.clientWidth;
      for (const [el, ns] of found) {
        const r = visibleRect(el);
        if (!r) continue;
        const left = Math.max(r.left - origin.left, pageLeft + ring);
        const right = Math.min(r.right - origin.left, pageRight - ring);
        const top = Math.max(r.top - origin.top, pageTop + ring);
        const bottom = r.bottom - origin.top;
        if (right - left < 1 || bottom - top < 1) continue;
        // The numbers straddle the mark's top left corner, so they cover little of the spot (a
        // name's first letter stays readable), but never leave the page.
        const over = -12 * k;
        next.push({
          key: ns.join('-'),
          ns,
          top,
          left,
          width: right - left,
          height: bottom - top,
          badgeX: Math.max(over, pageLeft + 4 * k - left),
          badgeY: Math.max(over, pageTop + 4 * k - top),
        });
      }
      // Only a change re-renders (the check below runs every second).
      setBoxes((last) =>
        JSON.stringify(last) === JSON.stringify(next) ? last : next,
      );
    };
    const place = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    measure();
    const observer = new ResizeObserver(place);
    observer.observe(document.body);
    window.addEventListener('resize', place);
    // A photo strip scrolled sideways, and photos that load late and move what follows them.
    document.addEventListener('scroll', place, true);
    document.addEventListener('load', place, true);
    // A font swap can move a spot without changing the page's size (a short page keeps its
    // min-height), which the observer above doesn't see: placed again when fonts load, and once a
    // second as a backstop (a few rectangles).
    document.fonts.addEventListener('loadingdone', place);
    const backstop = window.setInterval(place, 1000);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
      document.removeEventListener('load', place, true);
      document.fonts.removeEventListener('loadingdone', place);
      window.clearInterval(backstop);
    };
  }, [spots, version, k]);

  // "Show me": the spot to the middle of the page's height, and into its strip's view. A press
  // that lands before the draft is drawn waits for it; for a second after, the spot is kept in
  // place while late photos and fonts move the page.
  const round = go?.round ?? 0;
  const brought = useRef({ round: 0, until: 0, at: 0 });
  useLayoutEffect(() => {
    if (!go) return;
    const bring = (behavior: ScrollBehavior) => {
      const el = shown(spotSelector(go.spot));
      if (!el) return false;
      const strip = el.closest('[data-strip]');
      if (strip instanceof HTMLElement) {
        const s = strip.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        strip.scrollTo({
          left: strip.scrollLeft + r.left - s.left - (s.width - r.width) / 2,
          behavior,
        });
      }
      const r = el.getBoundingClientRect();
      const room = window.innerHeight;
      const top =
        r.height > room - 32 ? r.top - 16 : r.top - (room - r.height) / 2;
      window.scrollTo({ top: Math.max(0, window.scrollY + top), behavior });
      return true;
    };
    // Where the spot is on the page (not on screen: scrolling doesn't move it).
    const at = () => {
      const el = shown(spotSelector(go.spot));
      return el ? el.getBoundingClientRect().top + window.scrollY : null;
    };
    if (brought.current.round !== round) {
      if (!bring(reduced() ? 'instant' : 'smooth')) return;
      brought.current = {
        round,
        until: performance.now() + 1000,
        at: at() ?? 0,
      };
      return;
    }
    // The page moved under a spot just shown (a photo or font arrived): keep it in view.
    const now = at();
    if (
      performance.now() < brought.current.until &&
      now !== null &&
      Math.abs(now - brought.current.at) > 1
    ) {
      brought.current.at = now;
      bring('instant');
    }
  }, [round, go, boxes]);

  return createPortal(
    <div
      ref={layer}
      className="spot-layer"
      aria-hidden="true"
      style={{ ['--spot-k' as string]: String(k) }}
    >
      {boxes.map((box) => (
        <div
          key={
            go && box.ns.includes(go.spot.n) ? `${box.key}@${round}` : box.key
          }
          className="spot-mark"
          data-spot-mark={box.ns.join(' ')}
          {...(go && box.ns.includes(go.spot.n) ? { 'data-go': '' } : {})}
          style={{
            top: box.top,
            left: box.left,
            width: box.width,
            height: box.height,
          }}
        >
          <span
            className="spot-mark__badges"
            style={{ left: box.badgeX, top: box.badgeY }}
          >
            {box.ns.map((n) => (
              <span key={n} className="spot-badge">
                {n}
              </span>
            ))}
          </span>
        </div>
      ))}
    </div>,
    document.body,
  );
}
