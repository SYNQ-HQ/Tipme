/**
 * A newer copy of what is being edited arrived: what the person changed stays as they typed it, and
 * the rest takes the newer value.
 */
export function keepTyped<T extends object>(typed: T, was: T, now: T): T {
  const next = (Array.isArray(typed) ? [...typed] : { ...typed }) as T;
  for (const key of Object.keys(now) as (keyof T)[])
    if (typed[key] === was[key]) next[key] = now[key];
  return next;
}
