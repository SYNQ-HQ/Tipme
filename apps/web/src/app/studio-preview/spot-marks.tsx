'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { findSpot, type PreviewSpot, type SpotFound } from './preview-message';
import { placeBadges, sameSpot, spotKey } from './spot-layout';
import './spot-marks.css';

interface Box {
  /** What the mark is (its first spot's block, photo or area), never its number. */
  key: string;
  spots: PreviewSpot[];
  ns: number[];
  top: number;
  left: number;
  width: number;
  height: number;
  /** Where the numbers sit, from the mark's corner (spot-layout.ts placeBadges). */
  badgeX: number;
  badgeY: number;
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

/** How long a "Show me" waits for its spot to be drawn before the frame says it isn't. */
const GO_DEADLINE = 3000;
/** The pulse (2 × 600 ms) and the second the spot is kept in view while the page settles. */
const PULSE = 1300;
const KEEP = 1000;

/** The spot to the middle of the page's height, and into its strip's view. */
function bring(el: Element, behavior: ScrollBehavior) {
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
  const top = r.height > room - 32 ? r.top - 16 : r.top - (room - r.height) / 2;
  window.scrollTo({ top: Math.max(0, window.scrollY + top), behavior });
}

/**
 * The design check's spots on the preview (design 2026-12-01-studio-check-spots): each spot an
 * outline and its number, the numbers the Check tab shows. Three rings, black, white, black
 * (spot-marks.css), so one of them stands out next to any spot and on any page, in every style
 * and mode; forced colours leave them as they are. `scale` is the frame's, so the rings and badges
 * keep their size on screen. Marks on one element share an outline; marks whose corners meet
 * keep their numbers apart. Drawn in a layer over the page, so the page's own markup is
 * untouched; it follows the page as it changes.
 *
 * "Show me" (`go`, a new `round` each press) scrolls the page, and a photo strip sideways, to the
 * spot, pulses it (not with reduced motion) and keeps it in view for a second while late photos
 * and fonts settle. The spot is known by what it is, not its number, so a fix that renumbers the
 * spots never pulses another one; the pulse ends with its animation. A spot not drawn yet is
 * waited for briefly (a draft still arriving), then `onShown` says it isn't there; nothing is
 * retried after that.
 */
export function SpotMarks({
  spots,
  scale,
  go,
  version,
  onShown,
}: {
  spots: PreviewSpot[];
  scale: number;
  go: { spot: PreviewSpot; round: number } | null;
  /** Changes with every draft drawn, so the marks are placed again. */
  version: unknown;
  onShown(spot: PreviewSpot, found: SpotFound): void;
}) {
  const layer = useRef<HTMLDivElement>(null);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const k = scale > 0 ? Math.min(4, 1 / scale) : 1;

  useLayoutEffect(() => {
    let frame = 0;
    const measure = () => {
      const origin = layer.current?.getBoundingClientRect();
      if (!origin) return;
      // Lowest number first: it keeps its corner when numbers would meet.
      const ordered = [...spots].sort((a, b) => a.n - b.n);
      const found = new Map<Element, PreviewSpot[]>();
      for (const spot of ordered) {
        // A gallery photo the page doesn't draw is marked on its block.
        const at = findSpot(document, spot);
        if (!at) continue;
        found.set(at.el, [...(found.get(at.el) ?? []), spot]);
      }
      // The page's top left corner, in the layer's coordinates.
      const pageLeft = -window.scrollX - origin.left;
      const pageTop = -window.scrollY - origin.top;
      // A spot that runs to the page's edge (a full-bleed cover) is marked just inside it, so
      // its rings show on every side.
      const ring = 7 * k;
      const pageRight = pageLeft + document.documentElement.clientWidth;
      const rects: Omit<Box, 'badgeX' | 'badgeY'>[] = [];
      for (const [el, at] of found) {
        const r = visibleRect(el);
        if (!r) continue;
        const left = Math.max(r.left - origin.left, pageLeft + ring);
        const right = Math.min(r.right - origin.left, pageRight - ring);
        const top = Math.max(r.top - origin.top, pageTop + ring);
        const bottom = r.bottom - origin.top;
        if (right - left < 1 || bottom - top < 1) continue;
        rects.push({
          key: spotKey(at[0]!),
          spots: at,
          ns: at.map((s) => s.n),
          top,
          left,
          width: right - left,
          height: bottom - top,
        });
      }
      const badges = placeBadges(rects, { k, pageLeft, pageTop, pageRight });
      const next = rects.map((r, i) => ({
        ...r,
        badgeX: badges[i]!.badgeX,
        badgeY: badges[i]!.badgeY,
      }));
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
    // With nothing to mark, nothing to follow (M-6).
    if (spots.length === 0) return;
    const observer = new ResizeObserver(place);
    observer.observe(document.body);
    window.addEventListener('resize', place);
    // A photo strip scrolled sideways, and photos that load late and move what follows them.
    document.addEventListener('scroll', place, true);
    document.addEventListener('load', place, true);
    // A font swap can move a spot without changing the page's size (a short page keeps its
    // min-height), which the observer above doesn't see: placed again when fonts load, and once a
    // second as a backstop (a few rectangles). Marks inside a sticky part follow a frame late.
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

  // "Show me". `pending`: asked for, not drawn yet (until its deadline). `keep`: shown, and kept
  // in view while the page settles. `pulse`: the mark drawing attention, until its animation ends.
  const [pulse, setPulse] = useState<{
    spot: PreviewSpot;
    round: number;
  } | null>(null);
  const pending = useRef<{
    spot: PreviewSpot;
    round: number;
    deadline: number;
  } | null>(null);
  const keep = useRef<{ spot: PreviewSpot; until: number; at: number } | null>(
    null,
  );
  const answer = useRef(onShown);
  useEffect(() => {
    answer.current = onShown;
  });
  const round = go?.round ?? 0;

  // A new press: wait for its spot, at most GO_DEADLINE.
  useLayoutEffect(() => {
    if (!go) return;
    pending.current = {
      spot: go.spot,
      round: go.round,
      deadline: performance.now() + GO_DEADLINE,
    };
    keep.current = null;
    const timer = window.setTimeout(() => {
      const waiting = pending.current;
      if (waiting && waiting.round === go.round) {
        pending.current = null;
        answer.current(waiting.spot, 'none');
      }
    }, GO_DEADLINE);
    return () => window.clearTimeout(timer);
    // Only a new press starts this; `go` changes only with its round.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round]);

  // Each time the marks are placed: show a waiting spot once it is drawn, and keep a shown one
  // in view while the page settles.
  useLayoutEffect(() => {
    const now = performance.now();
    const waiting = pending.current;
    if (waiting) {
      const at =
        now <= waiting.deadline ? findSpot(document, waiting.spot) : null;
      if (at) {
        pending.current = null;
        bring(at.el, reduced() ? 'instant' : 'smooth');
        keep.current = {
          spot: waiting.spot,
          until: now + KEEP,
          at: at.el.getBoundingClientRect().top + window.scrollY,
        };
        setPulse({ spot: waiting.spot, round: waiting.round });
        answer.current(waiting.spot, at.found);
      }
      return;
    }
    const held = keep.current;
    if (!held) return;
    if (now > held.until) {
      keep.current = null;
      return;
    }
    const at = findSpot(document, held.spot);
    if (!at) return;
    const y = at.el.getBoundingClientRect().top + window.scrollY;
    if (Math.abs(y - held.at) > 1) {
      held.at = y;
      bring(at.el, 'instant');
    }
  }, [round, boxes, version]);

  // The pulse ends with its animation; the mark is then an ordinary mark again.
  useEffect(() => {
    if (!pulse) return;
    const timer = window.setTimeout(() => setPulse(null), PULSE);
    return () => window.clearTimeout(timer);
  }, [pulse]);

  return createPortal(
    <div
      ref={layer}
      className="spot-layer"
      aria-hidden="true"
      style={{ ['--spot-k' as string]: String(k) }}
    >
      {boxes.map((box) => {
        const pulsing =
          pulse !== null && box.spots.some((s) => sameSpot(s, pulse.spot));
        return (
          <div
            key={pulsing ? `${box.key}@${pulse.round}` : box.key}
            className="spot-mark"
            data-spot-mark={box.ns.join(' ')}
            {...(pulsing ? { 'data-go': '' } : {})}
            style={{
              top: box.top,
              left: box.left,
              width: box.width,
              height: box.height,
            }}
          >
            <span
              className="spot-mark__badges"
              // Offsets are from the spot's corner; the mark's padding box starts 4 px out.
              style={{ left: box.badgeX + 4 * k, top: box.badgeY + 4 * k }}
            >
              {box.ns.map((n) => (
                <span key={n} className="spot-badge">
                  {n}
                </span>
              ))}
            </span>
          </div>
        );
      })}
    </div>,
    document.body,
  );
}
