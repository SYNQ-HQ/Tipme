import type { BrowserContext, Page } from '@playwright/test';

/*
 * Which browsers show the poster per browser (posterOn, poster-preview.ts), with what to do before
 * someone signs in there. Its own module with no imports, so helpers.ts can ask without importing
 * poster-preview.ts and the database code behind it (scripts/ci-studio.test.mjs follows imports).
 */
const browsers = new WeakMap<
  BrowserContext,
  (email: string) => Promise<void>
>();

/** Marks a browser; `beforeSignIn` runs with each email signInWithEmail signs in with there. */
export function markPosterBrowser(
  context: BrowserContext,
  beforeSignIn: (email: string) => Promise<void>,
) {
  browsers.set(context, beforeSignIn);
}

/** Whether posterOn marked this page's browser. */
export const posterBrowser = (page: Page) => browsers.has(page.context());

/** In a marked browser, what posterOn asked for before a sign-in (listing the email). */
export async function beforePosterSignIn(page: Page, email: string) {
  await browsers.get(page.context())?.(email);
}
