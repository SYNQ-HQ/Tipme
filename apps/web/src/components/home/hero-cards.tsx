'use client';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';

/**
 * The hero's four example cards on the purple panel (homepage redesign, 9 Dec 2026; the design is
 * docs/design/redesign/boards/HomepageV2.dc.html). They are a picture of what TipMe makes and can be
 * dragged about like objects on a desk. Nothing here is money: the amounts are pills, "Tip" shows a
 * pretend answer for two seconds, and no request is made.
 *
 * The photos and the QR are server-rendered and passed in as slots, so this island carries only
 * the behaviour. Dragging is applied straight to the element (no re-render per pointer move).
 * Each card is four nested boxes so the transforms never fight: the outer one takes the drag offset,
 * the next the entrance, the next the looping motion, and the card itself its tilt.
 */

type CardId = 'tobi' | 'zainab' | 'toast' | 'qr';
const IDS: readonly CardId[] = ['tobi', 'zainab', 'toast', 'qr'];

/** The stage is drawn 460px wide; a narrower column scales it down to fit. */
const DESIGN_WIDTH = 460;

/** Zainab sets her own amounts; the keys say them short so ₦1,000,000 fits (owner, 3 Nov 2026). */
const AMOUNTS = [
  { key: '₦100k', full: '₦100,000' },
  { key: '₦500k', full: '₦500,000' },
  { key: '₦1M', full: '₦1,000,000' },
] as const;

// PLACEHOLDER (design sample copy, awaiting the owner's approval): the three sample tips the
// notification cycles through.
const NOTES = [
  { amount: '₦5,000', text: '“Your stream got me through finals week.”' },
  { amount: '₦10,000', text: '“Best set of the year. Pure vibes!”' },
  { amount: '₦2,000', text: '“Thanks for the great service today.”' },
] as const;

const NOTE_EVERY_MS = 3600;
const SENT_FOR_MS = 1800;

// The equaliser behind Zainab's name: [x, y, height] of each bar in the 320 x 110 picture.
const BARS = [
  [20, 50, 40],
  [34, 34, 56],
  [48, 60, 30],
  [62, 24, 66],
  [76, 44, 46],
  [90, 30, 60],
  [104, 56, 34],
  [118, 38, 52],
  [132, 20, 70],
  [146, 48, 42],
  [160, 32, 58],
  [174, 62, 28],
  [188, 40, 50],
  [202, 26, 64],
  [216, 52, 38],
  [230, 36, 54],
  [244, 58, 32],
  [258, 28, 62],
  [272, 46, 44],
  [286, 34, 56],
] as const;

type Offsets = Record<CardId, [number, number]>;
const zero = (): Offsets => ({
  tobi: [0, 0],
  zainab: [0, 0],
  toast: [0, 0],
  qr: [0, 0],
});

export function HeroCards({
  tobiPhoto,
  zainabPhoto,
  qr,
}: {
  tobiPhoto: ReactNode;
  zainabPhoto: ReactNode;
  qr: ReactNode;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const offsets = useRef<Offsets>(zero());
  const scale = useRef(1);
  const drag = useRef<{
    id: CardId;
    pointerId: number;
    startX: number;
    startY: number;
    fromX: number;
    fromY: number;
  } | null>(null);
  const front = useRef(IDS.length);

  const [amount, setAmount] = useState(1);
  const [sent, setSent] = useState(false);
  const sentTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const [note, setNote] = useState(0);
  const [visible, setVisible] = useState(true);
  const [pointed, setPointed] = useState(false);

  // Fit the drawing to its column, and tell the CSS (which also sizes the box around it).
  useEffect(() => {
    const box = stage.current;
    if (!box) return;
    const fit = () => {
      const next = Math.min(1, box.clientWidth / DESIGN_WIDTH);
      scale.current = next;
      box.style.setProperty('--home-s', String(next));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // The notification changes text only while it can be seen, with motion welcome and no pointer on
  // the cards: it is live-region text, and moving text should never run on unattended.
  useEffect(() => {
    const box = stage.current;
    if (!box || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(entry?.isIntersecting ?? true),
    );
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: no-preference)');
    if (!motion.matches || !visible || pointed) return;
    const timer = setInterval(
      () => setNote((n) => (n + 1) % NOTES.length),
      NOTE_EVERY_MS,
    );
    return () => clearInterval(timer);
  }, [visible, pointed]);

  useEffect(() => () => clearTimeout(sentTimer.current), []);

  // Dragging is one set of listeners on the stage (not one per card, and nothing read during
  // render): a press on a card starts it, and pointer capture keeps the moves coming to the card.
  useEffect(() => {
    const box = stage.current;
    if (!box) return;

    const place = (card: HTMLElement, id: CardId, lifted: boolean) => {
      const [x, y] = offsets.current[id];
      card.style.transform = `translate(${x}px, ${y}px)${lifted ? ' scale(1.04)' : ''}`;
    };
    const cardOf = (target: EventTarget | null) => {
      const card = (target as Element | null)?.closest<HTMLElement>(
        '[data-card]',
      );
      return card && box.contains(card)
        ? { card, id: card.dataset['card'] as CardId }
        : null;
    };

    const down = (event: globalThis.PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      // The amount keys and Tip are real buttons: a press on one is a press, not a drag.
      if ((event.target as Element).closest('button')) return;
      const hit = cardOf(event.target);
      if (!hit) return;
      event.preventDefault();
      hit.card.setPointerCapture(event.pointerId);
      const [fromX, fromY] = offsets.current[hit.id];
      drag.current = {
        id: hit.id,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        fromX,
        fromY,
      };
      front.current += 1;
      hit.card.style.zIndex = String(front.current);
      hit.card.dataset['dragging'] = 'true';
      place(hit.card, hit.id, true);
    };
    const move = (event: globalThis.PointerEvent) => {
      const d = drag.current;
      if (!d || d.pointerId !== event.pointerId) return;
      const hit = cardOf(event.target);
      if (!hit || hit.id !== d.id) return;
      // The drawing may be scaled down, and the offset is in its own pixels.
      offsets.current[d.id] = [
        d.fromX + (event.clientX - d.startX) / scale.current,
        d.fromY + (event.clientY - d.startY) / scale.current,
      ];
      place(hit.card, d.id, true);
    };
    const up = (event: globalThis.PointerEvent) => {
      const d = drag.current;
      if (!d || d.pointerId !== event.pointerId) return;
      drag.current = null;
      const hit = cardOf(event.target);
      if (!hit) return;
      delete hit.card.dataset['dragging'];
      place(hit.card, hit.id, false);
    };

    box.addEventListener('pointerdown', down);
    box.addEventListener('pointermove', move);
    box.addEventListener('pointerup', up);
    // A cancelled touch (a call, a system gesture) ends the drag where it is.
    box.addEventListener('pointercancel', up);
    return () => {
      box.removeEventListener('pointerdown', down);
      box.removeEventListener('pointermove', move);
      box.removeEventListener('pointerup', up);
      box.removeEventListener('pointercancel', up);
    };
  }, []);

  // Back to where they started: the cards spring home (the CSS transition on .home-drag).
  const reset = () => {
    offsets.current = zero();
    for (const card of stage.current?.querySelectorAll<HTMLElement>(
      '[data-card]',
    ) ?? [])
      card.style.transform = 'translate(0px, 0px)';
  };

  const tip = () => {
    setSent(true);
    clearTimeout(sentTimer.current);
    sentTimer.current = setTimeout(() => setSent(false), SENT_FOR_MS);
  };

  const current = NOTES[note] ?? NOTES[0];
  const chosen = AMOUNTS[amount] ?? AMOUNTS[1];

  return (
    <div className="home-stagewrap">
      <div
        className="home-stage"
        ref={stage}
        role="group"
        aria-label="Example TipMe cards: a page, a tip note and a QR code. They can be dragged."
        onPointerEnter={() => setPointed(true)}
        onPointerLeave={() => setPointed(false)}
      >
        <div className="home-stage__canvas">
          <div
            className="home-panel home-enter"
            style={{ '--d': '.1s' } as CSSProperties}
          >
            <svg
              width="100%"
              height="100%"
              viewBox="0 0 400 500"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <path
                d="M-20 380 C80 300 160 440 260 340 S380 260 440 300"
                fill="none"
                stroke="#9B66FF"
                strokeWidth="40"
                strokeLinecap="round"
              />
              <path
                d="M-20 120 C60 60 140 160 240 90 S380 40 440 80"
                fill="none"
                stroke="#8A4DFC"
                strokeWidth="28"
                strokeLinecap="round"
              />
            </svg>
          </div>

          {/* Tobi: yellow cover, tilted back. */}
          <div className="home-drag home-drag--tobi" data-card="tobi">
            <div
              className="home-enter"
              style={{ '--d': '.3s' } as CSSProperties}
            >
              <div className="home-float" style={{ animationDelay: '-1.2s' }}>
                <div className="home-card home-card--tobi">
                  <div className="home-card__cover home-card__cover--yellow" />
                  <div className="home-card__body home-card__body--small">
                    <span className="home-avatar home-avatar--small">
                      {tobiPhoto}
                    </span>
                    <span className="home-card__name home-card__name--small">
                      Tobi
                    </span>
                    <span className="home-card__role">DJ and producer</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Zainab: the main card, with amounts that answer a press. */}
          <div className="home-drag home-drag--zainab" data-card="zainab">
            <div
              className="home-enter"
              style={{ '--d': '.2s' } as CSSProperties}
            >
              <div
                className="home-card home-card--zainab"
                role="group"
                aria-label="Zainab’s example tip page. Example only: no payment is made."
              >
                <div className="home-card__cover home-card__cover--night">
                  <svg
                    className="home-eq"
                    width="100%"
                    height="110"
                    viewBox="0 0 320 110"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <g fill="#FF5C8A" opacity="0.9">
                      {BARS.map(([x, y, h]) => (
                        <rect key={x} x={x} y={y} width="6" height={h} />
                      ))}
                    </g>
                  </svg>
                </div>
                <div className="home-card__body">
                  <span className="home-avatar">{zainabPhoto}</span>
                  <div>
                    <div className="home-card__title">
                      <span className="home-card__name">Zainab</span>
                      <span className="home-pro">
                        <svg
                          viewBox="0 0 12 12"
                          width="10"
                          height="10"
                          aria-hidden="true"
                        >
                          <path
                            d="M6 0l1.4 4.6L12 6 7.4 7.4 6 12 4.6 7.4 0 6l4.6-1.4z"
                            fill="currentColor"
                          />
                        </svg>
                        Pro
                      </span>
                    </div>
                    <div className="home-card__role">
                      Streamer · usetipme.xyz/@zainab
                    </div>
                  </div>
                  <div className="home-amounts">
                    {AMOUNTS.map((option, index) => (
                      <button
                        key={option.key}
                        type="button"
                        className="home-amount money"
                        aria-pressed={index === amount}
                        onClick={() => {
                          setAmount(index);
                          setSent(false);
                        }}
                      >
                        {option.key}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="tm-button tm-button--continue home-tip"
                    onClick={tip}
                  >
                    {sent ? (
                      <>
                        Tip sent
                        <svg
                          viewBox="0 0 16 16"
                          width="16"
                          height="16"
                          aria-hidden="true"
                        >
                          <path
                            d="M3 8.5l3 3 7-7"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </>
                    ) : (
                      <>
                        Tip <span className="money">{chosen.full}</span>
                      </>
                    )}
                  </button>
                  {/* Visual demo only; say so for those who cannot see the pill change. */}
                  <span className="sr-only" role="status">
                    {sent ? 'Example only. No payment was made.' : ''}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* A tip note drifts in. Its text changes every few seconds while it is in view. */}
          <div className="home-drag home-drag--toast" data-card="toast">
            <div
              className="home-enter"
              style={{ '--d': '.9s' } as CSSProperties}
            >
              <div className="home-float" style={{ animationDelay: '-2.4s' }}>
                <div className="home-card home-card--toast">
                  <span className="home-beat" aria-hidden="true">
                    <svg width="18" height="18" viewBox="0 0 24 24">
                      <path
                        d="M12 21C5 16 2 12 2 8a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 4-3 8-10 13z"
                        fill="#7A32F9"
                      />
                    </svg>
                  </span>
                  <div
                    className="home-toast__text"
                    aria-live="polite"
                    aria-atomic="true"
                  >
                    <strong>
                      New tip · <span className="money">{current.amount}</span>
                    </strong>
                    <div>{current.text}</div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* The QR tile bounces now and then. */}
          <div className="home-drag home-drag--qr" data-card="qr">
            <div
              className="home-enter"
              style={{ '--d': '.6s' } as CSSProperties}
            >
              <div className="home-bounce">
                <div
                  className="home-card home-card--qr"
                  role="img"
                  aria-label="Example TipMe QR code"
                >
                  {qr}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div
        className="home-hint home-enter"
        style={{ '--d': '1.2s' } as CSSProperties}
      >
        <span className="home-hint__tag">
          <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Drag the cards
        </span>
        <button type="button" className="home-reset" onClick={reset}>
          Reset
        </button>
      </div>
    </div>
  );
}
