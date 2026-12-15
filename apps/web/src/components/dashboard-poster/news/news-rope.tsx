'use client';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';
import type { WhatsNewEntry } from '@tipme/contracts';
import { readDashboardLite } from '@/lib/dashboard-lite';
import { newsDate, newsTag } from '@/lib/poster-news';
import {
  layoutRow,
  nudge,
  ropeColumns,
  smoothScroll,
  stepSwing,
  type SwingState,
} from '@/lib/tip-ropes';
import { reducedMotion } from '../effects';

const noSubscribe = () => () => {};
function subscribeReduced(onChange: () => void) {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
const RESIZE_MS = 180;
/** The reference's width before it is measured. */
const UNMEASURED = 1000;

/**
 * The entries as paper cards clipped to ropes (reference docRope 1692–1700): three to a row on a
 * desktop, one under 620px. The same rope layout and damped-pendulum swing as the Tips ropes
 * (lib/tip-ropes.ts). Nothing swings in reduced motion or lite, while the page is hidden or the
 * ropes are off screen, or after unmount.
 */
export function NewsRope({ entries }: { entries: WhatsNewEntry[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const lite = useSyncExternalStore(
    noSubscribe,
    () => readDashboardLite(window),
    () => false,
  );
  const reduced = useSyncExternalStore(
    subscribeReduced,
    reducedMotion,
    () => false,
  );
  const swing = useRef<{ el: HTMLElement; s: SwingState; last: number }[]>([]);
  const kick = useRef<() => void>(() => {});
  const phone = (width || UNMEASURED) < 620;
  const columns = phone ? 1 : Math.min(3, ropeColumns(width || UNMEASURED));

  useLayoutEffect(() => {
    const measure = () => setWidth(box.current?.clientWidth ?? 0);
    measure();
    let timer = 0;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, RESIZE_MS);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  useLayoutEffect(() => {
    const root = box.current;
    if (!root) return;
    const list: typeof swing.current = [];
    root.querySelectorAll<HTMLElement>('.dpn-rrow').forEach((row) => {
      const ri = Number(row.dataset.r);
      const els = [...row.querySelectorAll<HTMLElement>('.dpn-rcard')];
      if (!els.length) return;
      const out = layoutRow(
        els.map((el) => ({
          x: el.offsetLeft + el.offsetWidth / 2,
          w: el.offsetWidth,
          h: el.offsetHeight,
          i: Number(el.dataset.i),
        })),
        row.offsetWidth,
        ri,
        phone,
      );
      const [back, front] = row.querySelectorAll('.dpn-ropesvg');
      if (!back || !front) return;
      back.innerHTML = out.path;
      front.innerHTML = out.front;
      row.style.marginTop = `${out.marginTop}px`;
      els.forEach((el, k) => {
        const hung = out.cards[k];
        if (!hung) return;
        el.style.marginTop = `${hung.top}px`;
        el.style.setProperty('--r', `${hung.lean}deg`);
        list.push({
          el,
          last: 0,
          s: { a: 0, v: 0, len: hung.len, g: hung.g, ph: hung.ph },
        });
      });
    });
    swing.current = list;
    kick.current();
  }, [entries, columns, width, phone]);

  useEffect(() => {
    const root = box.current;
    if (!root || lite || reduced) return;
    let raf = 0;
    let lastT = 0;
    let scrollAcc = 0;
    let scrollV = 0;
    let lastY = window.scrollY;
    let visible = true;
    const step = (t: number) => {
      if (document.hidden || !visible || !swing.current.length) {
        raf = 0;
        return;
      }
      const dt = Math.min(0.034, lastT ? (t - lastT) / 1000 : 0.016);
      lastT = t;
      const inst = Math.max(-2600, Math.min(2600, scrollAcc / dt));
      scrollAcc = 0;
      scrollV = smoothScroll(scrollV, inst, dt);
      stepSwing(
        swing.current.map((c) => c.s),
        dt,
        t,
        scrollV,
      );
      for (const c of swing.current) {
        const out = Math.round(c.s.a * 100) / 100;
        if (out !== c.last) {
          c.last = out;
          c.el.style.setProperty('--a', `${out}deg`);
        }
      }
      raf = requestAnimationFrame(step);
    };
    const start = () => {
      if (!raf && !document.hidden && visible) {
        lastT = 0;
        raf = requestAnimationFrame(step);
      }
    };
    kick.current = start;
    const onScroll = () => {
      scrollAcc += window.scrollY - lastY;
      lastY = window.scrollY;
      start();
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const el = (e.target as Element | null)?.closest?.('.dpn-rcard');
      const hit = swing.current.find((c) => c.el === el);
      if (hit) nudge(hit.s, e.movementX || 0);
    };
    const observer = new IntersectionObserver((seen) => {
      visible = seen.some((e) => e.isIntersecting);
      if (visible) start();
    });
    observer.observe(root);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', start);
    root.addEventListener('pointermove', onMove, { passive: true });
    start();
    return () => {
      kick.current = () => {};
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', start);
      root.removeEventListener('pointermove', onMove);
    };
  }, [lite, reduced]);

  const rows: WhatsNewEntry[][] = [];
  for (let at = 0; at < entries.length; at += columns)
    rows.push(entries.slice(at, at + columns));
  return (
    <div className="dpn-ropes" ref={box}>
      {rows.map((row, r) => (
        <div
          key={r}
          className="dpn-rrow"
          data-r={r + 40}
          style={{ zIndex: r % 2 ? 3 : 1 }}
        >
          <svg className="dpn-ropesvg" aria-hidden="true" />
          {row.map((entry, j) => {
            const i = r * columns + j + 400;
            const style: CSSProperties = {
              margin: `0 ${phone ? 0 : -6}px`,
              zIndex: 1 + (i % 3),
              flex: '1 1 0',
            };
            return (
              <article
                key={entry.number}
                className="dpn-rcard dpn-card dp-paper"
                data-i={i}
                style={style}
              >
                <small>
                  {newsTag(entry).toUpperCase()} · {newsDate(entry.liveOn)}
                </small>
                <h3>{entry.line}</h3>
              </article>
            );
          })}
          {Array.from({ length: columns - row.length }, (_, f) => (
            <i key={`fill-${f}`} className="dpn-rfill" />
          ))}
          <svg className="dpn-ropesvg front" aria-hidden="true" />
        </div>
      ))}
    </div>
  );
}
