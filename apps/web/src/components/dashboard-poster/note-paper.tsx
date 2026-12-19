'use client';
import Link from 'next/link';
import { useRef, type CSSProperties } from 'react';
import { HOLD_SLOP_PX } from '@/app/dashboard/use-hold';
import { HiddenAmount } from './hidden-amount';
import { hintDone } from './hints';

type Spot = { x: string; y: string; r: number };

const spotStyle = (spot: Spot) =>
  ({ '--x': spot.x, '--y': spot.y, '--r': `${spot.r}deg` }) as CSSProperties;

// The pile's stacking order: a note picked up goes on top.
let top = 5;

/**
 * A supporter's note on paper with a binder clip (the reference's .lnote): the amount, the note,
 * and "— Name · when". It opens the tip; a press that moves past the hold slop drags it around the
 * pile instead (and then does not open it). Without `href` it is the new account's placeholder.
 * With Hide balance on (`hidden`), its amount is the blurred stand-in, as the balance's is (G2 #2).
 */
export function NotePaper({
  amount,
  text,
  name,
  when,
  href,
  spot,
  hidden = false,
}: {
  amount?: string;
  text: string;
  name?: string;
  when?: string;
  href?: string;
  spot: Spot;
  hidden?: boolean;
}) {
  const press = useRef<{
    x: number;
    y: number;
    bx: number;
    by: number;
    dragging: boolean;
  } | null>(null);
  const moved = useRef({ x: 0, y: 0 });
  const dragged = useRef(false);

  if (!href)
    return (
      <div className="dp-paper dp-note dp-note-still" style={spotStyle(spot)}>
        <q>Your first note will land here.</q>
        <small>Notes from supporters show up as they come in.</small>
      </div>
    );

  return (
    <Link
      href={href}
      className="dp-paper dp-note"
      style={spotStyle(spot)}
      draggable={false}
      onPointerDown={(e) => {
        if (e.button) return;
        dragged.current = false;
        press.current = {
          x: e.clientX,
          y: e.clientY,
          bx: moved.current.x,
          by: moved.current.y,
          dragging: false,
        };
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (!p) return;
        const dx = e.clientX - p.x;
        const dy = e.clientY - p.y;
        if (!p.dragging) {
          if (Math.hypot(dx, dy) <= HOLD_SLOP_PX) return;
          p.dragging = true;
          dragged.current = true;
          hintDone('H4');
          e.currentTarget.setPointerCapture(e.pointerId);
          e.currentTarget.classList.add('dp-drag');
          top += 1;
          e.currentTarget.style.zIndex = String(top);
        }
        moved.current = { x: p.bx + dx, y: p.by + dy };
        e.currentTarget.style.translate = `${moved.current.x}px ${moved.current.y}px`;
      }}
      onPointerUp={(e) => {
        press.current = null;
        e.currentTarget.classList.remove('dp-drag');
      }}
      onPointerCancel={(e) => {
        press.current = null;
        e.currentTarget.classList.remove('dp-drag');
      }}
      onClickCapture={(e) => {
        // A drag is not a tap: the note stays where it was put. In the capture phase, so the
        // screen wipe (its own capture listener on <main>) sees the click handled and leaves it.
        if (dragged.current) {
          e.preventDefault();
          dragged.current = false;
        }
      }}
    >
      {amount &&
        (hidden ? (
          <span className="dp-note-a dp-hidden">
            <HiddenAmount />
          </span>
        ) : (
          <span className="dp-note-a">{amount}</span>
        ))}
      <q>{text}</q>
      <small>
        — {name}
        {when ? ` · ${when}` : ''}
      </small>
    </Link>
  );
}
