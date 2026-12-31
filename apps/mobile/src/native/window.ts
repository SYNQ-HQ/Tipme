/**
 * The little of a browser's `window` the shared logic uses: its own named events ("your bank
 * changed", "roles changed") and storage that lasts one visit. Never `document`: libraries take that to
 * mean a web page.
 */
type Listener = (event: { type: string }) => void;
type Target = {
  addEventListener?: unknown;
  removeEventListener?: unknown;
  dispatchEvent?: unknown;
  sessionStorage?: unknown;
  Event?: unknown;
  navigator?: unknown;
  location?: unknown;
  history?: unknown;
};

/** Storage for one visit: gone when the app is closed, as a tab's is. */
export function visitStorage() {
  const kept = new Map<string, string>();
  return {
    get length() {
      return kept.size;
    },
    key: (i: number) => [...kept.keys()][i] ?? null,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, String(value)),
    removeItem: (key: string) => void kept.delete(key),
    clear: () => kept.clear(),
  };
}

let visit: ReturnType<typeof visitStorage> | null = null;
/** Signed out: nothing one person typed is left for the next (a tab closes for that; an app stays open). */
export const forgetVisit = (): void => visit?.clear();

export function installWindow(target: Target): void {
  if (typeof target.addEventListener !== 'function') {
    const all = new Map<string, Set<Listener>>();
    target.addEventListener = (type: string, listener: Listener) => {
      const set = all.get(type) ?? new Set();
      all.set(type, set.add(listener));
    };
    target.removeEventListener = (type: string, listener: Listener) =>
      void all.get(type)?.delete(listener);
    target.dispatchEvent = (event: { type: string }) => {
      for (const listener of [...(all.get(event.type) ?? [])]) listener(event);
      return true;
    };
  }
  visit ??= visitStorage();
  target.sessionStorage ??= visit;
  target.Event ??= class {
    constructor(readonly type: string) {}
  };
}

/**
 * The address a shared file might read: the website's own, with whatever part a link that opened the app
 * carried (an invitation's `#join=`), until it is used. `leave` is where `location.assign` goes.
 */
export function installAddress(
  target: Target,
  webOrigin: string,
  leave: (url: string) => void,
): void {
  const location = {
    origin: webOrigin,
    href: `${webOrigin}/`,
    host: webOrigin.replace(/^https?:\/\//, ''),
    pathname: '/',
    search: '',
    hash: '',
    assign: (url: string | URL) => leave(String(url)),
  };
  const put = (name: string, value: unknown) =>
    Object.defineProperty(target, name, {
      value,
      configurable: true,
      writable: true,
    });
  put('location', location);
  // Sign up remembers its choice here for a browser's own Back. The phone has its own way back.
  put('history', {
    state: null,
    pushState: () => undefined,
    replaceState: () => void (location.hash = ''),
  });
}

/** The phone's clipboard under the name the shared logic uses for a browser's. */
export function installClipboard(
  target: Target,
  write: (text: string) => Promise<unknown>,
): void {
  const nav = (target.navigator ??= {}) as { clipboard?: unknown };
  nav.clipboard ??= {
    writeText: async (text: string) => {
      await write(text);
    },
  };
}
