// The six-box code sheet's logic (SCREENS.md §8, "code sent (six-box code entry in a sheet)"):
// pure, so it is unit tested. Relative imports only: node --test reads this file.

export const CODE_LENGTH = 6;

/** What a key or a paste did: the boxes now, and the box that has the focus next. */
export type CodeBoxes = { cells: string[]; focus: number };

const digitsOf = (raw: string) => raw.replace(/\D/g, '');

/** The boxes for a value of up to six digits; anything else in it is dropped. */
export function cellsFromValue(value: string): string[] {
  const digits = digitsOf(value).slice(0, CODE_LENGTH);
  return Array.from({ length: CODE_LENGTH }, (_, i) => digits[i] ?? '');
}

/** The digits in order, with no gaps (what the API is sent). */
export const valueOfCells = (cells: readonly string[]) => cells.join('');

/**
 * Something was typed, pasted or autofilled into box `index`. One digit fills the box; several (a
 * paste, or an autofilled code) fill from this box onward, but a full six always fills every box.
 * Typing over a filled box gives it "74": the new digit is the one that isn't the old one.
 */
export function enterDigits(
  cells: readonly string[],
  index: number,
  raw: string,
): CodeBoxes {
  let digits = digitsOf(raw);
  if (digits.length === 0) return { cells: [...cells], focus: index };
  if (digits.length === 2 && cells[index]) {
    digits = digits.replace(cells[index], '');
    if (digits.length === 0) digits = cells[index];
  }
  const next = [...cells];
  const start = digits.length >= CODE_LENGTH ? 0 : index;
  const used = digits.slice(0, CODE_LENGTH - start);
  for (let i = 0; i < used.length; i += 1) next[start + i] = used[i] ?? '';
  return {
    cells: next,
    focus: Math.min(start + used.length, CODE_LENGTH - 1),
  };
}

/** Backspace in box `index`: clears it, or when it is empty goes back and clears the one before. */
export function backspaceAt(
  cells: readonly string[],
  index: number,
): CodeBoxes {
  const next = [...cells];
  if (next[index]) {
    next[index] = '';
    return { cells: next, focus: index };
  }
  if (index === 0) return { cells: next, focus: 0 };
  next[index - 1] = '';
  return { cells: next, focus: index - 1 };
}
