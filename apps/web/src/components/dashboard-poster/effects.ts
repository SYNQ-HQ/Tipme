// Tap sparks and shake (tipme-dashboard MOTION §2): every tap on a pill, tab, chip, icon button,
// sticker or stamp throws seven small hearts from the pointer and plays the tap sound. Never under
// reduced motion, and no sparks in lite mode.

import { rippleBox } from '@/lib/dashboard-fx';

const HEART =
  'M16 29C6 21 1 15 1 9a7.5 7.5 0 0 1 15-2 7.5 7.5 0 0 1 15 2c0 6-5 12-15 20z';
const COLOURS = ['#fff', '#0b0b0b', '#b58cff', '#7A32F9'];
const SVG_NS = 'http://www.w3.org/2000/svg';

export const TAP_FX_SELECTOR =
  '.dp-pill, .dps-tabs a, .dps-tabbar a, .dps-tabbar button, .dps-icon, .dps-me, .dp-stk, .dp-stkfab, .dp-stamp, .dpt-chipbtn, .dpt-seg button, .dpq-pill, .dpe-seg button, .dpc-iconbtn, .dppro-stamp';

/** Seven hearts burst from (x, y), 30–76px out, over 480–740ms, then are removed. */
export function sparks(x: number, y: number): void {
  for (let i = 0; i < 7; i += 1) {
    const e = document.createElement('i');
    // Inline, so the sparks need no stylesheet outside the dashboard's (.spk in the reference).
    Object.assign(e.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      zIndex: '130',
      pointerEvents: 'none',
      width: '14px',
      height: '13px',
    });
    e.setAttribute('aria-hidden', 'true');
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 32 30');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '13');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('fill', COLOURS[i % 4] ?? '#fff');
    path.setAttribute('d', HEART);
    svg.appendChild(path);
    e.appendChild(svg);
    document.body.appendChild(e);
    const a = Math.random() * 6.28;
    const d = 30 + Math.random() * 46;
    const animation = e.animate(
      [
        {
          transform: `translate(${x - 7}px,${y - 6}px) scale(.3)`,
          opacity: 1,
        },
        {
          transform: `translate(${x - 7 + Math.cos(a) * d}px,${y - 6 + Math.sin(a) * d - 16}px) scale(${0.8 + Math.random()}) rotate(${Math.random() * 120 - 60}deg)`,
          opacity: 0,
        },
      ],
      {
        duration: 480 + Math.random() * 260,
        easing: 'cubic-bezier(.2,.7,.2,1)',
      },
    );
    animation.onfinish = () => e.remove();
    animation.oncancel = () => e.remove();
  }
}

/** A short shake (the reference's .shk), restarted if it is already shaking. */
export function shake(el: HTMLElement): void {
  el.classList.remove('dp-shk');
  void el.offsetWidth;
  el.classList.add('dp-shk');
  window.setTimeout(() => el.classList.remove('dp-shk'), 600);
}

/**
 * Sparks and the tap sound on every tap inside `root` that lands on one of TAP_FX_SELECTOR. The
 * sound gates itself on the sound toggle. Returns the cleanup.
 */
export function wireTapFx(
  root: HTMLElement,
  o: {
    reduced: () => boolean;
    lite: () => boolean;
    play: (name: 'tap') => void;
  },
): () => void {
  const onDown = (e: PointerEvent) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target?.closest(TAP_FX_SELECTOR)) return;
    o.play('tap');
    if (!o.reduced() && !o.lite()) sparks(e.clientX, e.clientY);
  };
  root.addEventListener('pointerdown', onDown, true);
  return () => root.removeEventListener('pointerdown', onDown, true);
}

/** Whether the person asked for reduced motion (no shakes, no buzz). */
export function reducedMotion(): boolean {
  return (
    typeof matchMedia === 'function' &&
    matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** A haptic tick (MOTION §10), never under reduced motion; ignored where there is no vibration. */
export function buzz(pattern: number | number[]): void {
  if (reducedMotion()) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Some browsers throw when vibration is blocked: a buzz is never needed.
  }
}

/**
 * Pills ripple from the tap (reference 1719). The reference also ripples `.chipbtn`, which does not
 * clip it (no position or overflow), so the ripple would spill past the chip: pills only, for now.
 */
export const RIPPLE_SELECTOR = '.dp-pill';

/** One ripple in `el` from the click's point (reference ripple), removed after 650ms. */
export function ripple(
  el: HTMLElement,
  e: { clientX: number; clientY: number },
): void {
  const { d, left, top } = rippleBox(
    el.getBoundingClientRect(),
    e.clientX,
    e.clientY,
  );
  const s = document.createElement('span');
  s.className = 'dps-ripple';
  s.setAttribute('aria-hidden', 'true');
  Object.assign(s.style, {
    width: `${d}px`,
    height: `${d}px`,
    left: `${left}px`,
    top: `${top}px`,
  });
  el.appendChild(s);
  window.setTimeout(() => s.remove(), 650);
}

/** The press ripple on every pill inside `root`; never reduced or lite. */
export function wireRipple(
  root: HTMLElement,
  o: { reduced: () => boolean; lite: () => boolean },
): () => void {
  const onClick = (e: MouseEvent) => {
    const target = e.target instanceof Element ? e.target : null;
    const el = target?.closest<HTMLElement>(RIPPLE_SELECTOR);
    if (!el || o.reduced() || o.lite()) return;
    ripple(el, e);
  };
  root.addEventListener('click', onClick, true);
  return () => root.removeEventListener('click', onClick, true);
}
