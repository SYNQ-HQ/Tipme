'use client';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import {
  CODE_LENGTH,
  backspaceAt,
  cellsFromValue,
  enterDigits,
  valueOfCells,
  type CodeBoxes as Boxes,
} from '@/lib/code-boxes';
import { PosterSheet } from '../poster-sheet';

/**
 * The poster Settings' code entry (SCREENS.md §8: "code sent (six-box code entry in a sheet)").
 * The email-change and recovery-email cards ask for their codes in a poster sheet of six
 * single-digit boxes while this context is on; with it off (today's Settings) they keep today's
 * plain code field, unchanged.
 */
const PosterCodesContext = createContext(false);
export const PosterCodesProvider = PosterCodesContext.Provider;
export const usePosterCodes = () => useContext(PosterCodesContext);

/** One code: six boxes, as a named group. The code the caller holds is the digits in order. */
function CodeBoxes({
  label,
  value,
  onChange,
  onComplete,
  problem,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (digits: string) => void;
  /** All six boxes are filled. */
  onComplete: () => void;
  problem: boolean;
  disabled: boolean;
}) {
  const [cells, setCells] = useState(() => cellsFromValue(value));
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  // The caller can empty or replace the code: follow it. A gap the user left (1 _ 3) is kept.
  if (value !== valueOfCells(cells)) setCells(cellsFromValue(value));

  const apply = (next: Boxes) => {
    setCells(next.cells);
    const digits = valueOfCells(next.cells);
    onChange(digits);
    const box = inputs.current[next.focus];
    box?.focus();
    box?.select();
    if (digits.length === CODE_LENGTH) onComplete();
  };
  const onKeyDown = (index: number) => (event: KeyboardEvent) => {
    if (event.key === 'Backspace') {
      event.preventDefault();
      apply(backspaceAt(cells, index));
    } else if (event.key === 'Delete') {
      event.preventDefault();
      apply({
        cells: cells.map((c, i) => (i === index ? '' : c)),
        focus: index,
      });
    } else if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      inputs.current[index - 1]?.focus();
    } else if (event.key === 'ArrowRight' && index < CODE_LENGTH - 1) {
      event.preventDefault();
      inputs.current[index + 1]?.focus();
    }
  };
  const onPaste = (index: number) => (event: ClipboardEvent) => {
    event.preventDefault();
    apply(enterDigits(cells, index, event.clipboardData.getData('text')));
  };
  return (
    <div role="group" aria-label={label} className="dpst-codes">
      <span className="dpst-codes-label" aria-hidden="true">
        {label}
      </span>
      <div className="dpst-codes-row">
        {cells.map((cell, index) => (
          <input
            // The boxes never reorder.
            key={index}
            ref={(el) => {
              inputs.current[index] = el;
            }}
            className="dpst-code-box"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            spellCheck={false}
            aria-label={`Digit ${index + 1} of ${CODE_LENGTH}`}
            aria-invalid={problem}
            disabled={disabled}
            value={cell}
            // No maxLength: an autofilled or pasted code arrives whole and is spread by enterDigits.
            onChange={(event) =>
              apply(enterDigits(cells, index, event.target.value))
            }
            onKeyDown={onKeyDown(index)}
            onPaste={onPaste(index)}
            onFocus={(event) => event.target.select()}
          />
        ))}
      </div>
    </div>
  );
}

export type CodeGroup = {
  id: string;
  label: string;
  value: string;
  onChange: (digits: string) => void;
};

/**
 * The sheet: a named dialog (focus moves into it, to the first box, and goes back to the button that
 * opened it) with one group of six boxes for each code asked for, then one button. A refused code
 * is announced as an alert; typing again clears it. Escape, the close button and a pull down close
 * it without losing the digits; the card's own button opens it again.
 */
export function CodeSheet({
  open,
  onClose,
  groups,
  note,
  problem,
  busy,
  submitLabel,
  onSubmit,
  onEdit,
}: {
  open: boolean;
  onClose: () => void;
  groups: CodeGroup[];
  note: string;
  /** The note says a code was refused: it is an alert, and the boxes are marked. */
  problem: boolean;
  busy: boolean;
  submitLabel: string;
  onSubmit: () => void;
  /** A digit was typed, pasted or removed. */
  onEdit: () => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const submit = useRef<HTMLButtonElement>(null);
  // PosterSheet opens the dialog in its own effect, which runs before this one: the boxes can take
  // the focus now.
  useEffect(() => {
    if (open) body.current?.querySelector<HTMLInputElement>('input')?.focus();
  }, [open]);
  // A refused code: the alert says so, and the first box is ready for another try.
  useEffect(() => {
    if (open && problem)
      body.current?.querySelector<HTMLInputElement>('input')?.focus();
  }, [open, problem]);
  const next = (index: number) => () => {
    const boxes = body.current?.querySelectorAll<HTMLInputElement>('input');
    const box = boxes?.[(index + 1) * CODE_LENGTH];
    if (box) box.focus();
    else submit.current?.focus();
  };
  return (
    <PosterSheet
      open={open}
      onClose={onClose}
      title="Enter your code"
      className="dpst-sheet dpst-code-sheet"
    >
      {!open ? null : (
        <div ref={body} className="dpst-code-body">
          <p className="dpst-sheet-note" role="status">
            {problem ? '' : note}
          </p>
          {problem && (
            <p className="dpst-sheet-note dpst-code-bad" role="alert">
              {note}
            </p>
          )}
          {groups.map((group, index) => (
            <CodeBoxes
              key={group.id}
              label={group.label}
              value={group.value}
              disabled={busy}
              problem={problem}
              onChange={(digits) => {
                group.onChange(digits);
                onEdit();
              }}
              onComplete={next(index)}
            />
          ))}
          <button
            ref={submit}
            type="button"
            className="dpst-pill dpst-pill-p"
            disabled={busy}
            onClick={onSubmit}
          >
            {submitLabel}
          </button>
        </div>
      )}
    </PosterSheet>
  );
}
