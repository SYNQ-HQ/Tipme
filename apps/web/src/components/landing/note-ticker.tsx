'use client';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react';
import {
  DAY_NOTES,
  NIGHT_NOTES,
  SPECIAL_NOTES,
  type TickerNote,
} from '@/lib/landing/copy';
import { subscribeScroll } from '@/lib/landing/scroll-bus';
import { useTmContext } from '@/lib/landing/use-tm-context';

const CAPTION = 'Example notes';

// One random draw per page load, read only on the client (the server snapshot is 0, so the server
// HTML keeps the unshuffled list and "/" can prerender). Never read during render on the server.
let shuffleDraw: number | null = null;
const noopSubscribe = () => () => {};
const clientShuffle = () => (shuffleDraw ??= Math.random());
const serverShuffle = () => 0;

const COLOURS = ['#7A32F9', '#b58cff', '#ff5fd2', 'currentColor'];

function Band({
  id,
  notes,
  copies,
  hideFirst,
  trackRef,
}: {
  trackRef: RefObject<HTMLDivElement | null>;
  id: string;
  notes: TickerNote[];
  copies: number;
  hideFirst: boolean;
}) {
  return (
    <div className="track" id={id} ref={trackRef}>
      {Array.from({ length: copies }, (_, k) =>
        notes.map(([amount, words, tone], i) => (
          <div
            key={`${k}-${i}`}
            className={tone ? `note ${tone}` : 'note'}
            aria-hidden={k > 0 || hideFirst ? true : undefined}
          >
            <b>{amount}</b>
            {words}
          </div>
        )),
      )}
    </div>
  );
}

/**
 * Two slanted bands of example tip notes sliding in opposite directions, faster while the page
 * scrolls (the speed comes from the driver's scroll feed, never a listener of its own) and slower
 * under a mouse. Its own frame loop runs only while the bands are on screen, and never under
 * reduced motion. Tapping a note throws hearts. The server renders the daytime list; the real
 * list (time of day or special date, shuffled) is chosen after mount.
 */
export function NoteTicker() {
  const [cheers, setCheers] = useState(0);
  const shuffle = useSyncExternalStore(
    noopSubscribe,
    clientShuffle,
    serverShuffle,
  );
  const root = useRef<HTMLDivElement>(null);
  const t1 = useRef<HTMLDivElement>(null);
  const t2 = useRef<HTMLDivElement>(null);

  // Which notes: the visitor's time of day or special date, known only after hydration. Until
  // then (and in the server HTML) the daytime list shows.
  const tc = useTmContext();
  const special = tc?.special ? SPECIAL_NOTES[tc.special] : null;
  const base: TickerNote[] = !tc
    ? DAY_NOTES
    : special
      ? special.notes
      : tc.period === 'evening' || tc.period === 'night'
        ? NIGHT_NOTES
        : DAY_NOTES;
  const shift = tc ? Math.floor(shuffle * base.length) : 0;
  const notes = base.slice(shift).concat(base.slice(0, shift));
  const caption = tc
    ? `${CAPTION} for the ${special ? special.caption : tc.period}`
    : CAPTION;

  // The slide.
  useEffect(() => {
    const el = root.current;
    const tracks = [t1.current, t2.current];
    if (!el || !tracks[0] || !tracks[1]) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const lanes = [
      { el: tracks[0], x: 0, dir: -1 },
      { el: tracks[1], x: 0, dir: 1 },
    ];
    let vel = 0;
    let hov = 0;
    let hovT = 0;
    let pending = 0;
    let raf = 0;
    let unsub: (() => void) | null = null;

    const frame = () => {
      const d = pending;
      pending = 0;
      vel += (Math.max(-60, Math.min(60, d)) * 0.35 - vel) * 0.12;
      hov += (hovT - hov) * 0.1;
      const sp = (1.1 + vel) * (1 - hov * 0.85);
      const sk = Math.max(-14, Math.min(14, vel * 1.2));
      const widths = lanes.map((l) => l.el.scrollWidth / 3);
      lanes.forEach((l, i) => {
        const w = widths[i] ?? 0;
        if (!w) return;
        l.x += l.dir * sp;
        if (l.x <= -w) l.x += w;
        if (l.x > 0) l.x -= w;
        l.el.style.transform = `translate3d(${l.x.toFixed(1)}px,0,0) skewX(${(-l.dir * sk).toFixed(2)}deg)`;
      });
      raf = requestAnimationFrame(frame);
    };
    const start = () => {
      pending = 0;
      unsub = subscribeScroll((_, dy) => {
        pending += dy;
      });
      raf = requestAnimationFrame(frame);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      unsub?.();
      unsub = null;
    };
    const io = new IntersectionObserver((en) => {
      stop();
      if (en[0]?.isIntersecting) start();
    });
    io.observe(el);
    const enter = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') hovT = 1;
    };
    const leave = () => {
      hovT = 0;
    };
    el.addEventListener('pointerenter', enter);
    el.addEventListener('pointerleave', leave);
    return () => {
      io.disconnect();
      stop();
      el.removeEventListener('pointerenter', enter);
      el.removeEventListener('pointerleave', leave);
      lanes.forEach((l) => {
        l.el.style.transform = '';
      });
    };
  }, []);

  // Cheers: hearts fly from a tapped note.
  const flying = useRef(new Set<HTMLElement>());
  const timers = useRef(new Set<number>());
  useEffect(() => {
    const spans = flying.current;
    const pops = timers.current;
    return () => {
      spans.forEach((s) => s.remove());
      spans.clear();
      pops.forEach((t) => window.clearTimeout(t));
      pops.clear();
    };
  }, []);

  const cheer = (target: EventTarget | null, x: number, y: number) => {
    const n = (target as Element | null)?.closest<HTMLElement>('.note');
    if (!n || !root.current?.contains(n)) return;
    setCheers((c) => c + 1);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    n.classList.remove('pop');
    void n.offsetWidth;
    n.classList.add('pop');
    const t = window.setTimeout(() => {
      timers.current.delete(t);
      n.classList.remove('pop');
    }, 500);
    timers.current.add(t);
    const r = n.getBoundingClientRect();
    const sym = (n.querySelector('b')?.textContent ?? '♥').charAt(0);
    for (let i = 0; i < 14; i++) {
      const s = document.createElement('span');
      s.className = 'cheer';
      s.setAttribute('aria-hidden', 'true');
      s.textContent = Math.random() < 0.6 ? '♥' : sym;
      s.style.color = COLOURS[i % 4] ?? 'currentColor';
      s.style.fontSize = `${16 + Math.random() * 22}px`;
      s.style.left = `${x || r.left + r.width / 2}px`;
      s.style.top = `${y || r.top + r.height / 2}px`;
      (root.current?.closest('.lp') ?? document.body).appendChild(s);
      flying.current.add(s);
      const dx = (Math.random() - 0.5) * 260;
      const dy = -80 - Math.random() * 180;
      const rot = (Math.random() - 0.5) * 120;
      const a = s.animate(
        [
          { transform: 'translate(-50%,-50%) scale(.4)', opacity: 1 },
          {
            transform: `translate(calc(-50% + ${dx * 0.6}px),calc(-50% + ${dy}px)) rotate(${rot / 2}deg) scale(1.1)`,
            opacity: 1,
            offset: 0.55,
          },
          {
            transform: `translate(calc(-50% + ${dx}px),calc(-50% + ${dy + 90}px)) rotate(${rot}deg) scale(.8)`,
            opacity: 0,
          },
        ],
        {
          duration: 900 + Math.random() * 400,
          easing: 'cubic-bezier(.2,.7,.3,1)',
        },
      );
      a.onfinish = () => {
        flying.current.delete(s);
        s.remove();
      };
    }
  };

  const rev = notes.slice().reverse();
  return (
    <div
      className="ticker"
      role="group"
      aria-label="Example tip notes"
      ref={root}
      onClick={(e) => cheer(e.target, e.clientX, e.clientY)}
    >
      <div className="band">
        <Band
          trackRef={t1}
          id="track"
          notes={notes}
          copies={3}
          hideFirst={false}
        />
      </div>
      <div className="band b2" aria-hidden="true">
        <Band trackRef={t2} id="track2" notes={rev} copies={3} hideFirst />
      </div>
      <div className="tickrow">
        <span id="love">
          {/* No hint before the first tap (owner, 11 Dec); a tap still cheers. */}
          {cheers === 0
            ? null
            : `${cheers} ${cheers === 1 ? 'cheer' : 'cheers'} sent. Keep tapping.`}
        </span>
        <span id="tickcap">{caption}</span>
      </div>
    </div>
  );
}
