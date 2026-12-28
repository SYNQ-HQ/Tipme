import { expect, type BrowserContext, type Page } from '@playwright/test';
import { sql } from './ops-helpers';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// The tip button on someone else's website (public API step 7): a pretend host site on another
// origin, the developer_api switch, and a spy on cookies and storage.

/**
 * A website that is not TipMe: another origin and another site than the stack's 127.0.0.1.
 * Answered by the test, so nothing listens there. On localhost because the browser lets only a
 * secure context (localhost is one) ask to reach a local address like the stack's.
 */
export const HOST = 'http://localhost:3999';

/**
 * A page beside the stack: another origin on the same site, so a frame in it is sent a test's own
 * cookies (redesign-preview.ts). For looks only: a real website is another site, like HOST.
 */
export const BESIDE = 'http://127.0.0.1:3999';

/** Serves `html` as the host site's page at HOST/<path>. */
export async function hostPage(
  context: BrowserContext,
  html: string,
  path = '/',
  host = HOST,
) {
  // The browser asks before a public site reaches a local address. Here the stack is on
  // 127.0.0.1; a real site loads usetipme.xyz, which is public, so nothing is asked there. Only
  // Chromium has this question: WebKit refuses the permission's name.
  if (context.browser()?.browserType().name() === 'chromium')
    await context.grantPermissions(['local-network-access']);
  await context.route(`${host}${path}`, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Example site</title></head><body>${html}</body></html>`,
    }),
  );
}

/** The script snippet as the builder hands it out, loading this stack's /embed/v1.js. */
export const scriptTag = (integrity: string) =>
  `<script src="${WEB_ORIGIN}/embed/v1.js" integrity="${integrity}" crossorigin="anonymous" async></script>`;

/**
 * Turns the live developer API on or off, and waits until the API answers so: it keeps a switch
 * for 15 s, and the web reads it from there. /embed/<handle> answers only while it is on.
 */
export async function developerApiTo(enabled: boolean) {
  await sql(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     VALUES ('developer_api', $1, 'staff', now(), 'e2e: tip button')
     ON CONFLICT (key) DO UPDATE SET enabled = $1`,
    [enabled],
  );
  await expect
    .poll(
      async () => {
        const response = await fetch(`${API_ORIGIN}/health/release`);
        return (
          (await response.json()) as { data?: { developerApi?: boolean } }
        ).data?.developerApi;
      },
      { timeout: 30_000 },
    )
    .toBe(enabled);
}

/**
 * /embed/<handle> answers only while the live developer API is open. The embed specs leave it on:
 * turning it off after them would race other specs on the lane that need it on, and every spec
 * that needs it sets it itself.
 */
export const developerApiOn = () => developerApiTo(true);

/**
 * Records every cookie or storage write any frame makes. Read with `writes(page)`: the frames'
 * records are gathered from each frame's own window.
 */
export async function spyOnStorage(context: BrowserContext) {
  await context.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __writes: string[] }).__writes = seen;
    for (const name of ['localStorage', 'sessionStorage'] as const) {
      try {
        const store = window[name];
        const set = store.setItem.bind(store);
        store.setItem = (key: string, value: string) => {
          seen.push(`${name}:${key}`);
          set(key, value);
        };
      } catch {
        // A sandboxed frame without storage: nothing to watch.
      }
    }
    const cookie = Object.getOwnPropertyDescriptor(
      Document.prototype,
      'cookie',
    );
    if (cookie?.set)
      Object.defineProperty(document, 'cookie', {
        configurable: true,
        get: () => cookie.get!.call(document),
        set: (value: string) => {
          seen.push(`cookie:${value.split('=')[0]}`);
          cookie.set!.call(document, value);
        },
      });
    try {
      const open = indexedDB.open.bind(indexedDB);
      indexedDB.open = (name: string, version?: number) => {
        seen.push(`indexedDB:${name}`);
        return open(name, version);
      };
    } catch {
      // No IndexedDB here.
    }
  });
}

/** Every storage write recorded in TipMe's frames and windows of this page. */
export async function writes(page: Page): Promise<string[]> {
  const all: string[] = [];
  for (const frame of page.frames())
    if (frame.url().startsWith(WEB_ORIGIN))
      all.push(
        ...(await frame
          .evaluate(
            () => (window as unknown as { __writes?: string[] }).__writes ?? [],
          )
          .catch(() => [])),
      );
  return all;
}

/** Whether a request went somewhere a TipMe embed may reach: TipMe's site or its API (photos). */
export const allowedFromEmbed = (url: string) =>
  url.startsWith(`${WEB_ORIGIN}/`) ||
  url.startsWith(`${API_ORIGIN}/v1/avatars/`) ||
  url.startsWith('data:');
