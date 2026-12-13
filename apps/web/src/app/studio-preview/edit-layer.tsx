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
import {
  EDIT_PLACEHOLDERS,
  EDIT_TARGETS,
  type EditField,
  type TextField,
} from './preview-message';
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
  /** The page's own type, spacing and colours there, so the field reads as the page's text. */
  look: CSSProperties;
  /** Nothing stored yet: the page draws the placeholder in this line. */
  empty?: true;
}

const NAMES: Record<EditField, string> = {
  displayName: 'Display name',
  role: 'What you do',
  bio: 'Bio',
  amount: 'Suggested amount',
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
    padding: s.padding,
    textIndent: s.textIndent,
    textTransform: s.textTransform as CSSProperties['textTransform'],
    fontStyle: s.fontStyle,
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

const placeholderOf = (field: EditField): string =>
  field === 'role' || field === 'bio' ? EDIT_PLACEHOLDERS[field] : '';

const naira = (minor: string) =>
  (BigInt(minor) / BigInt(100)).toLocaleString('en-NG');

/**
 * Every field the page draws now, in reading order: name, what you do, bio, then the amounts. Each
 * takes its element's own box: the page draws an empty what-you-do or bio as its placeholder in
 * its own line (`editedProfile`), so no field is ever laid over another line. A field the style
 * doesn't draw has no spot. `stored` is what each text field holds (the page may show a
 * placeholder or what is being typed instead); the placeholder lines are marked for their look.
 */
function measure(
  stored: Record<TextField, string>,
  placeholders: readonly ('role' | 'bio')[],
): Spot[] {
  const spots: Spot[] = [];
  for (const field of ['displayName', 'role', 'bio'] as const) {
    const el = drawn(EDIT_TARGETS[field]);
    if (!el) continue;
    const empty = field !== 'displayName' && placeholders.includes(field);
    if (empty) el.setAttribute('data-edit-placeholder', '');
    else el.removeAttribute('data-edit-placeholder');
    spots.push({
      key: field,
      field,
      text: stored[field],
      box: boxOf(el),
      look: lookOf(el),
      ...(empty ? { empty: true as const } : {}),
    });
  }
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
 * One field on the page: a see-through button the size of its text until it is pressed or reached
 * with Tab, then a real field in that very box, set in the page's own type and spacing, holding
 * what it says. The page draws what is typed as you go (`onTyping`), so the line grows and the
 * field follows it. Leaving posts what was typed (Enter leaves a one-line field; Escape puts it
 * back). The field keeps its own text while the page redraws, so a save elsewhere never takes it.
 */
function EditSpot({
  spot,
  k,
  locked,
  onEdit,
  onLocked,
  onTyping,
}: {
  spot: Spot;
  k: number;
  locked: boolean;
  onEdit(field: EditField, text: string, index?: number): void;
  onLocked(): void;
  onTyping(field: TextField, text: string | null): void;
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
  // Exactly the element's box: nothing reaches over the lines around it.
  const style = {
    top: spot.box.top,
    left: spot.box.left,
    width: spot.box.width,
    height: spot.box.height,
    ['--edit-k' as string]: String(k),
  } as CSSProperties;
  const typing = (next: string | null) => {
    if (spot.field !== 'amount') onTyping(spot.field, next);
  };
  if (!editing)
    return (
      <button
        type="button"
        className="edit-spot"
        data-empty={spot.empty || undefined}
        data-locked={locked || undefined}
        style={style}
        aria-label={
          locked
            ? `${name}, ₦${spot.text}. Choosing your own amounts is part of TipMe Pro.`
            : spot.empty
              ? `${name}, empty: ${placeholderOf(spot.field)}`
              : `${name}: ${spot.text}`
        }
        onFocus={start}
        onClick={locked ? onLocked : start}
      />
    );
  const leave = () => {
    setEditing(false);
    typing(null);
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
    placeholder: placeholderOf(spot.field),
    value: text,
    style: { ...spot.look, ...style },
    onChange: (event: { currentTarget: { value: string } }) => {
      setText(event.currentTarget.value);
      typing(event.currentTarget.value);
    },
    onBlur: leave,
    onKeyDown: keys,
  };
  return spot.field === 'bio' ? (
    <textarea {...common} />
  ) : (
    <input
      {...common}
      {...(spot.field === 'amount' ? { inputMode: 'numeric' as const } : {})}
    />
  );
}

/**
 * The poster Studio's fields on the preview page (coordinator ruling I5), each in its own text's
 * box, in a layer outside the inert page, following the page as it redraws (a new draft, a saved
 * name, what is being typed, late fonts).
 */
export function EditLayer({
  version,
  k,
  amounts,
  stored,
  placeholders,
  onEdit,
  onLocked,
  onTyping,
}: {
  version: unknown;
  k: number;
  amounts: boolean;
  stored: Record<TextField, string>;
  placeholders: readonly ('role' | 'bio')[];
  onEdit(field: EditField, text: string, index?: number): void;
  onLocked(): void;
  onTyping(field: TextField, text: string | null): void;
}) {
  const [spots, setSpots] = useState<Spot[]>([]);
  const storedKey = JSON.stringify(stored);
  const placeholderKey = placeholders.join();
  useLayoutEffect(() => {
    let frame = 0;
    const read = () => {
      const next = measure(
        JSON.parse(storedKey) as Record<TextField, string>,
        placeholderKey ? (placeholderKey.split(',') as ('role' | 'bio')[]) : [],
      );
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
  }, [version, storedKey, placeholderKey]);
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
          onTyping={onTyping}
        />
      ))}
    </div>,
    document.body,
  );
}
