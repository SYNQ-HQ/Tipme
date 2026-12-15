'use client';
import {
  useEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { NavIcon } from '../nav-icons';

// The pieces the poster Profile, Categories, Branches and Admins share (the Giving board's G15–G18,
// 15 Dec 2026), each the body of its row under the Giving home's "Set up.": the base scene's root,
// the say line, a field, a line of how it went, the confirm slip and a failed read. Styles: the
// poster Giving sheet for these lists, under .dpg .dpglist; the fields are Transactions' (.dpgt-*).

const COPY = GIVING_COPY.setup;

/** A body's root: the base scene's tokens (.dpglist) and its own screen's class. */
export function ListBody({
  screen,
  children,
  testId,
}: {
  screen: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div className={`dpglist ${screen}`} data-testid={testId}>
      {children}
    </div>
  );
}

/** The say line (board .gsay, calm in a row): today's words, the board's words highlighted. */
export function Say({
  say,
}: {
  say: { before: string; em: string; after: string };
}) {
  return (
    <p className="dpglist-p">
      {say.before}
      {say.em && <em>{say.em}</em>}
      {say.after}
    </p>
  );
}

/** The board's warning mark (giving.js GI.warn), beside an error. */
export function WarnIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    </svg>
  );
}

export type FieldControl = {
  id: string;
  className: string;
  'aria-invalid': boolean;
  'aria-describedby': string | undefined;
};

/** One field (board .field): the label, the box, its hint, and today's refusal under it. */
export function Field({
  id,
  label,
  hint,
  error,
  full = false,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  full?: boolean;
  children: (control: FieldControl) => ReactNode;
}) {
  const describedBy =
    [hint ? `${id}-hint` : '', error ? `${id}-error` : '']
      .filter(Boolean)
      .join(' ') || undefined;
  return (
    <div className={`dpgt-field${full ? ' dpgt-full' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children({
        id,
        className: `dpgt-inp${error ? ' dpglist-bad' : ''}`,
        'aria-invalid': Boolean(error),
        'aria-describedby': describedBy,
      })}
      {hint && (
        <p id={`${id}-hint`} className="dpgt-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="dpglist-err" role="alert">
          <WarnIcon />
          {error}
        </p>
      )}
    </div>
  );
}

/** A line of how it went (board .gstatus): today's words, green or red; always in the tree. */
export function Status({
  line,
  id,
}: {
  line: { tone: 'error' | 'status'; text: string };
  id?: string;
}) {
  return (
    <p
      id={id}
      className={`dpglist-status${line.text ? (line.tone === 'error' ? ' dpglist-bad-line' : ' dpglist-ok') : ''}`}
      role={line.tone === 'error' ? 'alert' : 'status'}
    >
      {line.text}
    </p>
  );
}

/** Focus went nowhere (the thing holding it has gone). */
const focusLost = () =>
  !document.activeElement || document.activeElement === document.body;

/**
 * When a form or slip in a row closes (cancelled, saved or refused) and took focus with it, focus
 * goes back to the row's key (board: menus and confirms return focus).
 */
export function useFocusBack(
  open: boolean,
  key: RefObject<HTMLElement | null>,
) {
  const was = useRef(open);
  useEffect(() => {
    if (was.current && !open)
      requestAnimationFrame(() => {
        if (focusLost()) key.current?.focus();
      });
    was.current = open;
  }, [open, key]);
}

/** The buttons a confirm slip may move between: the slip's own, enabled ones. */
const keysIn = (box: HTMLElement | null) =>
  Array.from(
    box?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [],
  );

/**
 * The confirm step on a slip (board .gslip, G16.4/.5, G17.3, G18.3): today's question and its two
 * keys. It opens on its first key, keeps Tab inside it, and Escape is its Cancel. `boxRef` is the
 * caller's when today's hook moves focus itself (Categories); otherwise focus lands here on opening,
 * and Cancel hands it back to `returnTo` (the key that opened it).
 */
export function ConfirmSlip({
  tone,
  label,
  text,
  yes,
  onYes,
  onCancel,
  busy,
  boxRef,
  returnTo,
}: {
  tone: 'unsure' | 'error';
  label: string;
  text: string;
  yes: string;
  onYes: () => void;
  onCancel: () => void;
  busy: boolean;
  boxRef?: RefObject<HTMLDivElement | null>;
  returnTo?: RefObject<HTMLElement | null>;
}) {
  const own = useRef<HTMLDivElement>(null);
  const box = boxRef ?? own;
  // Today's Categories hook focuses its own box; the others' land here once, on opening.
  useEffect(() => {
    if (!boxRef) keysIn(own.current)[0]?.focus();
  }, [boxRef]);
  // Closed any other way (a Yes refused, or done): focus back to its key if it is still there.
  const back = useRef(returnTo);
  useEffect(() => {
    back.current = returnTo;
  });
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        if (focusLost()) back.current?.current?.focus();
      });
    },
    [],
  );
  const cancel = () => {
    onCancel();
    if (returnTo) requestAnimationFrame(() => returnTo.current?.focus());
  };
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!busy) cancel();
      return;
    }
    if (event.key !== 'Tab') return;
    const keys = keysIn(box.current);
    if (keys.length === 0) return;
    const first = keys[0]!;
    const last = keys[keys.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };
  return (
    <div
      ref={box}
      className={`dpglist-slip dpglist-${tone}`}
      role="group"
      aria-label={label}
      onKeyDown={onKey}
    >
      <span className="dpglist-slip-ic" aria-hidden="true">
        {tone === 'error' ? <WarnIcon /> : <NavIcon name="info" />}
      </span>
      <div className="dpglist-sliptxt">
        <p>{text}</p>
        <div className="dpglist-keys">
          <button
            type="button"
            className="dp-pill dpglist-sm dpglist-k"
            disabled={busy}
            onClick={onYes}
          >
            {yes}
          </button>
          <button
            type="button"
            className="dp-pill dpglist-sm dpglist-ghost"
            disabled={busy}
            onClick={cancel}
          >
            {COPY.cancel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A read that failed: today's words and Try again, on the board's error slip. */
export function Failed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="dpglist-slip dpglist-error">
      <span className="dpglist-slip-ic" aria-hidden="true">
        <WarnIcon />
      </span>
      <div className="dpglist-sliptxt">
        <p role="alert">{COPY.loadFailed}</p>
        <div className="dpglist-keys">
          <button
            type="button"
            className="dp-pill dpglist-sm dpglist-k"
            onClick={onRetry}
          >
            {COPY.tryAgain}
          </button>
        </div>
      </div>
    </div>
  );
}
