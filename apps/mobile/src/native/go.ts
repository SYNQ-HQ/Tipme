export interface Goes {
  push: (href: never) => void;
  replace: (href: never) => void;
}

/** Opens one of the app's screens. */
export function go(router: Goes, to: string, how: 'push' | 'replace'): void {
  router[how](to as never);
}

/** Only the iPhone can open one page in several tabs (go.ios.ts). */
export const ownTab = (to: string): string => to;
