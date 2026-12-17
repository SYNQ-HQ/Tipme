// One Giving poster screen's place in the dashboard frame (dashboard-nav.ts): which pages are its
// own, the frame's scene there, and whether the page is built for the dark theme. Each screen has
// its own file beside this one, listed once in index.ts. Relative imports only: node --test reads
// these files.

export type GivingPosterRoute = {
  /** The screen's own pages. No two screens share a page (dashboard-nav.test.mjs). */
  matches: (pathname: string) => boolean;
  /** The frame's scene: a poster colour, or null for the calm base scene. */
  scene: 'purple' | 'lilac' | 'ink' | null;
  /** Built for the dark theme; otherwise the frame stays light on it. */
  dark: boolean;
};
