// The landing's theme and the visitor's handle live in localStorage, which can throw (blocked
// storage, private mode), so every access goes through these two.

export const THEME_KEY = 'tm-theme';
export const HANDLE_KEY = 'tm-handle';

export type Theme = 'light' | 'dark';

/** The saved choice if it is one of ours, otherwise the system setting. */
export function resolveTheme(
  saved: string | null,
  prefersLight: boolean,
): Theme {
  if (saved === 'light' || saved === 'dark') return saved;
  return prefersLight ? 'light' : 'dark';
}

/** `storage` defaults to the page's own; a caller holding another window passes its. */
export function safeGet(
  key: string,
  storage?: Pick<Storage, 'getItem'>,
): string | null {
  try {
    return (storage ?? localStorage).getItem(key);
  } catch {
    return null;
  }
}

export function safeSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage is blocked: the choice just isn't remembered */
  }
}

export function safeRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    /* storage is blocked: nothing to forget */
  }
}
