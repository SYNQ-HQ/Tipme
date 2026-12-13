'use client';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { EDIT_TARGETS, type EditField } from './preview-message';
import './edit-layer.css';

/** A place on the page, in the preview document's own coordinates (CSS px). */
interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** What a spot edits: its field, its amount's place, what it holds now, and how it looks. */
interface Spot {
  key: string;
  field: EditField;
  index?: number;
  text: string;
  box: Box;
  /** The page's own type and colours there, so the field reads as the page's text. */
  look: CSSProperties;
  /** No such text on the page yet: an "Add …" spot under the name. */
  empty?: true;
}

const NAMES: Record<EditField, string> = {
  displayName: 'Display name',
  role: 'What you do',
  bio: 'Bio',
  amount: 'Suggested amount',
};
const ADD: Partial<Record<EditField, string>> = {
  role: 'What you do',
  bio: 'Add a short bio',
};

/** The first match the page draws (Signboard draws its first section twice, one hidden). */
function drawn(selector: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(selector))
    if (el.getClientRects().length > 0) return el;
  return null;
}

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return {
    top: r.top + window.scrollY,
    left: r.left + window.scrollX,
    width: r.width,
    height: r.height,
  };
};

/** The colour behind an element: the first ancestor that paints one, else white. */
function backdrop(el: Element): string {
  for (let at: Element | null = el; at; at = at.parentElement) {
    const bg = getComputedStyle(at).backgroundColor;
    if (bg && bg !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(bg)) return bg;
  }
  return '#ffffff';
}

function lookOf(el: Element): CSSProperties {
  const s = getComputedStyle(el);
  return {
    fontFamily: s.fontFamily,
    fontSize: s.fontSize,
    fontWeight: s.fontWeight,
    lineHeight: s.lineHeight,
    letterSpacing: s.letterSpacing,
    textAlign: s.textAlign as CSSProperties['textAlign'],
    color: s.color,
    background: backdrop(el),
  };
}

const naira = (minor: string) =>
  (BigInt(minor) / BigInt(100)).toLocaleString('en-NG');

/** Every field the page draws now, in reading order: name, what you do, bio, then the amounts. */
function measure(bioHidden: boolean): Spot[] {
  const spots: Spot[] = [];
  const name = drawn(EDIT_TARGETS.displayName);
  if (!name) return spots;
  const nameBox = boxOf(name);
  let below = nameBox.top + nameBox.height + 4;
  const extra = (field: 'role' | 'bio') => {
    const el = drawn(EDIT_TARGETS[field]);
    if (el) {
      spots.push({
        key: field,
        field,
        text: el.textContent ?? '',
        box: boxOf(el),
        look: lookOf(el),
      });
      return;
    }
    // Not on the page yet: an "Add …" spot under the name, the width of it.
    spots.push({
      key: field,
      field,
      text: '',
      box: { top: below, left: nameBox.left, width: nameBox.width, height: 0 },
      look: { ...lookOf(name), fontSize: '15px', fontWeight: 600 },
      empty: true,
    });
    below += 48;
  };
  spots.push({
    key: 'displayName',
    field: 'displayName',
    text: name.textContent ?? '',
    box: nameBox,
    look: lookOf(name),
  });
  extra('role');
  if (!bioHidden) extra('bio');
  const amounts = [
    ...document.querySelectorAll<HTMLInputElement>(EDIT_TARGETS.amount),
  ].filter((input) => input.closest('label')?.getClientRects().length);
  amounts.forEach((input, index) => {
    const label = input.closest('label');
    if (!label || !/^\d+$/.test(input.value)) return;
    spots.push({
      key: `amount-${index}`,
      field: 'amount',
      index,
      text: naira(input.value),
      box: boxOf(label),
      look: lookOf(label),
    });
  });
  return spots;
}

/**
 * One field on the page: a see-through button over the text until it is pressed or reached with
 * Tab, then a real field over it, set in the page's own type, holding what it says. Leaving it
 * posts what was typed (Enter leaves a one-line field; Escape puts it back). The field keeps its
 * own text while the page redraws under it, so a save elsewhere never takes it away.
 */
function EditSpot({
  spot,
  k,
  locked,
  onEdit,
  onLocked,
}: {
  spot: Spot;
  k: number;
  locked: boolean;
  onEdit(field: EditField, text: string, index?: number): void;
  onLocked(): void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(spot.text);
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const cancelled = useRef(false);
  useEffect(() => {
    if (editing) field.current?.focus();
  }, [editing]);
  const start = () => {
    if (locked) return;
    cancelled.current = false;
    setText(spot.text);
    setEditing(true);
  };
  const name =
    spot.index === undefined
      ? NAMES[spot.field]
      : `${NAMES.amount} ${spot.index + 1}`;
  const style = {
    top: spot.box.top,
    left: spot.box.left,
    width: Math.max(spot.box.width, 44 * k),
    minHeight: Math.max(spot.box.height, 44 * k),
    ['--edit-k' as string]: String(k),
  } as CSSProperties;
  if (!editing)
    return (
      <button
        type="button"
        className="edit-spot"
        data-empty={spot.empty || undefined}
        data-locked={locked || undefined}
        style={{
          ...style,
          ...(spot.empty ? spot.look : {}),
          background: undefined,
        }}
        aria-label={
          locked
            ? `${name}, ₦${spot.text}. Choosing your own amounts is part of TipMe Pro.`
            : spot.empty
              ? `${ADD[spot.field]}`
              : `${name}: ${spot.text}`
        }
        onFocus={start}
        onClick={locked ? onLocked : start}
      >
        {spot.empty ? `+ ${ADD[spot.field]}` : null}
      </button>
    );
  const leave = () => {
    setEditing(false);
    if (!cancelled.current && text !== spot.text)
      onEdit(spot.field, text, spot.index);
  };
  const keys = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      cancelled.current = true;
      event.currentTarget.blur();
    } else if (event.key === 'Enter' && spot.field !== 'bio') {
      event.preventDefault();
      event.currentTarget.blur();
    }
  };
  const common = {
    ref: field,
    className: 'edit-field',
    'aria-label': name,
    placeholder: ADD[spot.field] ?? '',
    value: text,
    style: { ...style, ...spot.look },
    onChange: (event: { currentTarget: { value: string } }) =>
      setText(event.currentTarget.value),
    onBlur: leave,
    onKeyDown: keys,
  };
  return spot.field === 'bio' ? (
    <textarea {...common} rows={3} />
  ) : (
    <input
      {...common}
      {...(spot.field === 'amount' ? { inputMode: 'numeric' as const } : {})}
    />
  );
}

/**
 * The poster Studio's fields over the preview page (coordinator ruling I5), in a layer outside the
 * inert page, following the page as it redraws (a new draft, a saved name, late fonts).
 */
export function EditLayer({
  version,
  k,
  amounts,
  bioHidden,
  onEdit,
  onLocked,
}: {
  version: unknown;
  k: number;
  amounts: boolean;
  bioHidden: boolean;
  onEdit(field: EditField, text: string, index?: number): void;
  onLocked(): void;
}) {
  const [spots, setSpots] = useState<Spot[]>([]);
  useLayoutEffect(() => {
    let frame = 0;
    const read = () => {
      const next = measure(bioHidden);
      setSpots((last) =>
        JSON.stringify(last) === JSON.stringify(next) ? last : next,
      );
    };
    const place = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(read);
    };
    read();
    const observer = new ResizeObserver(place);
    observer.observe(document.body);
    window.addEventListener('resize', place);
    document.addEventListener('load', place, true);
    document.fonts.addEventListener('loadingdone', place);
    const backstop = window.setInterval(place, 1000);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', place);
      document.removeEventListener('load', place, true);
      document.fonts.removeEventListener('loadingdone', place);
      window.clearInterval(backstop);
    };
  }, [version, bioHidden]);
  if (spots.length === 0) return null;
  return createPortal(
    <div className="edit-layer">
      {spots.map((spot) => (
        // Keyed by field, never by text: a field being typed in stays as the page redraws.
        <EditSpot
          key={spot.key}
          spot={spot}
          k={k}
          locked={spot.field === 'amount' && !amounts}
          onEdit={onEdit}
          onLocked={onLocked}
        />
      ))}
    </div>,
    document.body,
  );
}
