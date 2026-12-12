// A row's "More" menu: where an arrow, Home or End key moves the focus. Pure, so the rules test
// without a browser. `disabled[i]` says item i can't be chosen; those are skipped.

/** The item to focus after `key` from item `from`, or null when the key moves nothing. */
export function menuMove(
  disabled: readonly boolean[],
  from: number,
  key: string,
): number | null {
  const count = disabled.length;
  const enabled = (index: number) => !disabled[index];
  if (!disabled.some((off) => !off)) return null;
  if (key === 'Home') return disabled.findIndex((_, index) => enabled(index));
  if (key === 'End') {
    for (let index = count - 1; index >= 0; index -= 1)
      if (enabled(index)) return index;
    return null;
  }
  const step = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
  if (step === 0) return null;
  for (let tried = 1; tried <= count; tried += 1) {
    const index = (((from + step * tried) % count) + count) % count;
    if (enabled(index)) return index;
  }
  return null;
}
