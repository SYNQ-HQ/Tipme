'use client';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react';
import type { MyTipRow } from '@tipme/contracts';
import type { TipsModel } from '@/app/dashboard/tips/use-tips';
import { useOnline } from '@/components/use-online';
import { readDashboardLite } from '@/lib/dashboard-lite';
import type { PosterTipsPhase } from '@/lib/poster-tips';
import {
  dragSwing,
  grabSwing,
  layoutRow,
  nudge,
  releaseSwing,
  ropeColumns,
  rr,
  smoothScroll,
  stepSwing,
  type SwingGrab,
  type SwingState,
} from '@/lib/tip-ropes';
import { reducedMotion } from '../effects';
import { Pill } from '../pill';
import { playSound } from '../sound-toggle';
import { useShareLink } from '../use-share-link';
import { HEART_PATH } from '../lower/icons';
import { TipCard, type CardTip } from './tip-card';
import { OFFLINE_REASON } from './tips-bar';
import { useRopeMode } from './use-rope-mode';
import { hintDone, HintTip, useHint } from '../hints';
import { HINT_WORDS } from '@/lib/dashboard-hints';

const noSubscribe = () => () => {};

/** Reduced motion, followed live: turning it on stops the swing at once. */
function subscribeReduced(onChange: () => void) {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}
const RESIZE_MS = 180;

/** The reference's width before it is measured. */
const UNMEASURED = 1000;

/**
 * Tips on ropes: rows of 2 (phone) or 3 to 5 cards on funicular ropes, each card a damped pendulum.
 * Laid out after mount and on resize; one rAF loop swings them. The loop does not run in reduced
 * motion or lite, while the page is hidden or the ropes are off screen, or after unmount. The
 * poster Reports hang a week's notes on the same ropes (inside a .dpt wrapper, for these classes).
 */
export function Ropes({
  items,
  now,
  lite,
  onOpen,
  swingFirstRef,
}: {
  items: CardTip[];
  now: number;
  lite: boolean;
  onOpen: (tipId: string, from?: HTMLElement) => void;
  /** Set to a way to swing the first card out, like a breeze (H5's nudge). */
  swingFirstRef?: { current: (() => boolean) | null };
}) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const reduced = useSyncExternalStore(
    subscribeReduced,
    reducedMotion,
    () => false,
  );
  // The tip that had focus, so a live tip that moves cards between rows doesn't drop it.
  const focused = useRef<string | null>(null);
  const swing = useRef<{ el: HTMLElement; s: SwingState; last: number }[]>([]);
  const kick = useRef<() => void>(() => {});
  const columns = ropeColumns(width || UNMEASURED);
  const phone = (width || UNMEASURED) < 620;

  // The row's width, now and (after a pause) when the window is resized.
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

  // The layout: ropes and clips drawn, each card hung from its clip.
  useLayoutEffect(() => {
    const root = box.current;
    if (!root) return;
    const list: typeof swing.current = [];
    root.querySelectorAll<HTMLElement>('.dpt-rrow').forEach((row) => {
      const ri = Number(row.dataset.r);
      const els = [...row.querySelectorAll<HTMLElement>('.dpt-rcard')];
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
      const [back, front] = row.querySelectorAll('.dpt-ropesvg');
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
          s: {
            a: 0,
            v: 0,
            len: hung.len,
            g: hung.g,
            ph: hung.ph,
          },
        });
      });
    });
    swing.current = list;
    kick.current();
    if (focused.current && document.activeElement === document.body)
      root
        .querySelector<HTMLElement>(
          `[data-tip="${CSS.escape(focused.current)}"]`,
        )
        ?.focus({ preventScroll: true });
  }, [items, columns, width, phone]);

  // The swing loop.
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
      // Tests only: an automated browser can count the steps (it never runs the loop unless
      // ?lite=0 turns lite off), so a loop that should be still can be shown to be still.
      if (navigator.webdriver) {
        const w = window as unknown as { __tmRopeFrames?: number };
        w.__tmRopeFrames = (w.__tmRopeFrames ?? 0) + 1;
      }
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
    if (swingFirstRef)
      swingFirstRef.current = () => {
        const first = swing.current[0];
        if (!first) return false;
        first.s.v += 70;
        start();
        return true;
      };
    const onScroll = () => {
      scrollAcc += window.scrollY - lastY;
      lastY = window.scrollY;
      start();
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const el = (e.target as Element | null)?.closest?.('.dpt-rcard');
      const hit = swing.current.find((c) => c.el === el);
      if (hit) nudge(hit.s, e.movementX || 0);
    };
    // Grab and fling (reference 1890–1897; MOTION §3 Drag): a mouse or pen press on a card, past
    // 6px it follows the pointer; let go, it swings on at the pointer's last speed with a whoosh,
    // and the click that ends the drag does not open the tip. Never on touch (scrolling wins).
    let grab: { s: SwingState; g: SwingGrab } | null = null;
    let flung = 0;
    const onGrab = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      const el = (e.target as Element | null)?.closest?.('.dpt-rcard');
      const hit = swing.current.find((c) => c.el === el);
      if (hit) grab = { s: hit.s, g: grabSwing(hit.s, e.clientX) };
    };
    const onDrag = (e: PointerEvent) => {
      if (!grab) return;
      dragSwing(grab.s, grab.g, e.clientX);
      if (grab.s.held) start();
    };
    const onLetGo = () => {
      if (!grab) return;
      hintDone('H5');
      if (releaseSwing(grab.s, grab.g)) {
        playSound('whoosh');
        flung = performance.now();
      }
      grab = null;
      start();
    };
    const onFlungClick = (e: MouseEvent) => {
      if (performance.now() - flung > 60) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const observer = new IntersectionObserver((entries) => {
      visible = entries.some((e) => e.isIntersecting);
      if (visible) start();
    });
    observer.observe(root);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', start);
    root.addEventListener('pointermove', onMove, { passive: true });
    root.addEventListener('pointerdown', onGrab);
    document.addEventListener('pointermove', onDrag);
    window.addEventListener('pointerup', onLetGo);
    window.addEventListener('pointercancel', onLetGo);
    root.addEventListener('click', onFlungClick, true);
    start();
    return () => {
      kick.current = () => {};
      if (swingFirstRef) swingFirstRef.current = null;
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', start);
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerdown', onGrab);
      document.removeEventListener('pointermove', onDrag);
      window.removeEventListener('pointerup', onLetGo);
      window.removeEventListener('pointercancel', onLetGo);
      root.removeEventListener('click', onFlungClick, true);
      if (grab) grab.s.held = false;
    };
  }, [lite, reduced, swingFirstRef]);

  const rows: CardTip[][] = [];
  for (let at = 0; at < items.length; at += columns)
    rows.push(items.slice(at, at + columns));
  return (
    <div
      className="dpt-ropes"
      ref={box}
      onBlur={(e) => {
        // Focus really left (the element is still there): a later relayout must not pull it back.
        // A card that was removed by a live tip keeps its place in `focused` to be restored.
        if ((e.target as HTMLElement).isConnected) focused.current = null;
      }}
      onFocus={(e) => {
        focused.current =
          (e.target as HTMLElement).closest<HTMLElement>('[data-tip]')?.dataset
            .tip ?? null;
      }}
    >
      {rows.map((row, r) => (
        <div
          key={r}
          className="dpt-rrow"
          data-r={r}
          style={{ zIndex: r % 2 ? 3 : 1 }}
        >
          <svg className="dpt-ropesvg" aria-hidden="true" />
          {row.map((tip, j) => {
            const i = r * columns + j;
            const overlap = Math.round(3 + rr(i, 5) * (phone ? 8 : 16));
            const style: CSSProperties = {
              marginRight:
                j === row.length - 1 && row.length === columns ? 0 : -overlap,
              marginLeft: j === 0 ? 0 : -overlap,
              zIndex: 1 + Math.floor(rr(i, 6) * 3),
              flex: `${(0.8 + rr(i, 7) * 0.5).toFixed(2)} 1 0`,
            };
            return (
              <TipCard
                key={tip.tipId}
                tip={tip}
                index={i}
                now={now}
                rope
                style={style}
                onOpen={onOpen}
              />
            );
          })}
          {Array.from({ length: columns - row.length }, (_, f) => (
            <i key={`fill-${f}`} className="dpt-rfill" />
          ))}
          <svg className="dpt-ropesvg front" aria-hidden="true" />
        </div>
      ))}
    </div>
  );
}

/** The wall: cards in columns, tilted, straightening on hover. */
function Wall({
  items,
  now,
  onOpen,
}: {
  items: MyTipRow[];
  now: number;
  onOpen: (tipId: string, from?: HTMLElement) => void;
}) {
  return (
    <div className="dpt-wall">
      {items.map((tip, i) => (
        <TipCard
          key={tip.tipId}
          tip={tip}
          index={i}
          now={now}
          rope={false}
          onOpen={onOpen}
        />
      ))}
    </div>
  );
}

/** The ropes or the wall, "Load more", and the empty states. */
export function TipsFeed({
  model,
  phase,
  onOpen,
}: {
  model: TipsModel;
  phase: PosterTipsPhase;
  /** A card was tapped: the tip's id. */
  onOpen: (tipId: string, from?: HTMLElement) => void;
}) {
  const [ropes] = useRopeMode();
  const online = useOnline();
  const { share, shared } = useShareLink();
  const lite = useSyncExternalStore(
    noSubscribe,
    () => readDashboardLite(window),
    () => false,
  );
  // H5 (hints board): mouse and pen only, on the ropes, not reduced or lite (the notes hang still
  // there). Hidden from screen readers: each note is already a button that opens the tip.
  const fine = useSyncExternalStore(
    noSubscribe,
    () => matchMedia('(hover: hover) and (pointer: fine)').matches,
    () => false,
  );
  const still = useSyncExternalStore(
    subscribeReduced,
    reducedMotion,
    () => true,
  );
  const swingFirstRef = useRef<(() => boolean) | null>(null);
  const h5 = useHint(
    'H5',
    phase === 'list' &&
      ropes &&
      fine &&
      !still &&
      !lite &&
      Boolean(model.items?.length),
  );
  return (
    <div className="dpt-feed" aria-busy={phase === 'loading'}>
      {model.newTips && !model.inPlace && (
        <div className="dpt-new">
          <Pill tone="black" onClick={model.showNewTips}>
            New tips: show
          </Pill>
        </div>
      )}
      {phase === 'none' && (
        <div className="dpt-empty dpt-none">
          <svg viewBox="0 0 32 30" aria-hidden="true">
            <path
              fill="var(--pl)"
              stroke="#7a32f9"
              strokeWidth="1.4"
              d={HEART_PATH}
            />
          </svg>
          <b>No tips yet</b>
          <span>Share your link or put your QR where people can see it.</span>
          <Pill tone="black" icon="share" onClick={() => void share()}>
            Share my link
          </Pill>
          <p role="status" className="dpt-shared">
            {shared}
          </p>
        </div>
      )}
      {phase === 'nomatch' && (
        <div className="dpt-empty dpt-nomatch">
          <b>Nothing matches</b>
          <span>Try another filter or search.</span>
        </div>
      )}
      {phase === 'list' &&
        model.items &&
        (ropes ? (
          <>
            {h5 && (
              <div className="dphx-row">
                <HintTip
                  id="H5"
                  text={HINT_WORDS.H5}
                  srHidden
                  delay={900}
                  nudge={() => swingFirstRef.current?.() ?? false}
                />
              </div>
            )}
            <Ropes
              items={model.items}
              now={model.now}
              lite={lite}
              onOpen={onOpen}
              swingFirstRef={swingFirstRef}
            />
          </>
        ) : (
          <Wall items={model.items} now={model.now} onOpen={onOpen} />
        ))}
      {phase === 'list' && model.next && (
        <div className="dpt-morewrap">
          <button
            type="button"
            className="dp-lpill dpt-more"
            disabled={!online}
            title={online ? undefined : OFFLINE_REASON}
            onClick={() => void model.showMore()}
          >
            Load more
            {!online && <span className="dp-sr">. {OFFLINE_REASON}</span>}
          </button>
        </div>
      )}
    </div>
  );
}
