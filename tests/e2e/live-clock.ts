import { expect, type Page } from '@playwright/test';

// Timer tests on the page's fake clock (Playwright's page.clock), so a test that once sat for 30 to
// 70 real seconds to show a timer did or didn't fire moves the page's time instead. Each area keeps
// one test on the real clock as a witness that the real timer still fires (see each spec).
//
// Everything here is timed on the page's clock (performance.now, which the fake clock moves), so a
// read and the stream message that caused it can be told apart. The live stream itself is real: its
// messages arrive in real time and are stamped with the page's (paused) time when they come.

/** `at` is the page's performance.now(); `wall` its Date.now() (both on the fake clock). */
export type LiveSeen = { type: string; at: number; wall: number };
export type LiveRead = { at: number; wall: number };

interface LiveWindow {
  __live: LiveSeen[];
  __reads: LiveRead[];
  __pending: number;
  __sources: EventSource[];
}

/**
 * Before the page loads: records each stream message, and each `fetch` whose URL matches `read`
 * (when it leaves, and how many are still on their way).
 */
export async function recordLive(page: Page, read: RegExp) {
  await page.addInitScript((source) => {
    const pattern = new RegExp(source);
    const w = window as unknown as LiveWindow;
    w.__live = [];
    w.__reads = [];
    w.__pending = 0;
    w.__sources = [];
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      if (!pattern.test(url)) return nativeFetch(input, init);
      w.__reads.push({ at: performance.now(), wall: Date.now() });
      w.__pending += 1;
      return nativeFetch(input, init).finally(() => {
        w.__pending -= 1;
      });
    };
    const Native = window.EventSource;
    window.EventSource = class extends Native {
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init);
        w.__sources.push(this);
        this.addEventListener('message', (event) => {
          try {
            const type = (JSON.parse(String(event.data)) as { type: string })
              .type;
            w.__live.push({ type, at: performance.now(), wall: Date.now() });
          } catch {
            // Not ours to judge: the client ignores it too.
          }
        });
      }
    };
  }, read.source);
}

/** The reads and stream messages so far, on the page's clock. */
export const liveTimeline = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as LiveWindow;
    return {
      reads: w.__reads.map((r) => r.at),
      wallReads: w.__reads.map((r) => r.wall),
      live: [...w.__live],
      pending: w.__pending,
      now: performance.now(),
    };
  });

const pendingReads = (page: Page) =>
  page.evaluate(() => (window as unknown as LiveWindow).__pending);

/** Every matching read the page has started has finished. */
export const readsSettled = (page: Page) =>
  expect.poll(() => pendingReads(page), { timeout: 10_000 }).toBe(0);

/**
 * The server's heartbeat, as it comes every 20 s in life (LIVE_HEARTBEAT_MS): the client's 50 s
 * watchdog sees it and keeps the connection. On a moved clock no real heartbeat arrives in time.
 */
const heartbeat = (page: Page) =>
  page.evaluate(() => {
    for (const source of (window as unknown as LiveWindow).__sources)
      if (source.readyState === EventSource.OPEN)
        source.dispatchEvent(new Event('hb'));
  });

/**
 * Pauses the page's clock (it flows as usual from install until now), a little ahead of its time,
 * so no tick is due at the moment it stops.
 */
export async function pauseClock(page: Page) {
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + 2000);
}

/**
 * Moves the paused page clock `ms` forward in steps of `step`, each read finished before the next
 * step, so timers fire at exact page times. With `heartbeats`, the stream gets its heartbeat every
 * 20 s of page time, as in life.
 */
export async function advance(
  page: Page,
  ms: number,
  { step = 1000, heartbeats = false } = {},
) {
  let sinceBeat = 0;
  for (let t = 0; t < ms; t += step) {
    await page.clock.runFor(step);
    sinceBeat += step;
    if (heartbeats && sinceBeat >= 20_000) {
      await heartbeat(page);
      sinceBeat = 0;
    }
    await readsSettled(page);
  }
}
