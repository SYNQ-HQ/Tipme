import type { BrowserContext, Page } from '@playwright/test';
import { sql } from './ops-helpers';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// The tip button on someone else's website (public API step 7): a pretend host site on another
// origin, the developer_api switch, and a spy on cookies and storage.

/** A website that is not TipMe. Answered by the test; never a real address. */
export const HOST = 'http://host.test';

/** Serves `html` as the host site's page at HOST/<path>. */
export async function hostPage(
  context: BrowserContext,
  html: string,
  path = '/',
) {
  await context.route(`${HOST}${path}`, (route) =>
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

/** /embed/<handle> answers only while the live developer API is open. */
export async function developerApiOn() {
  await sql(
    `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
     VALUES ('developer_api', true, 'staff', now(), 'e2e: tip button')
     ON CONFLICT (key) DO UPDATE SET enabled = true`,
  );
}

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
