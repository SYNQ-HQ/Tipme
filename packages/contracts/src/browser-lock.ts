import { z } from 'zod';
import { withdrawalPinSchema } from './withdrawal-pin.js';

/*
 * The website's lock (owner, 31 Dec 2026; ADR-0026), behind the `browser_lock` switch: a browser that
 * asks for it locks after 15 minutes away, and opens with the withdrawal PIN or an emailed code. The
 * server holds it: until then every other signed-in route answers 423 BROWSER_LOCKED.
 */

/** How long a browser with the lock on stays open after it was last used. */
export const BROWSER_LOCK_AFTER_MS = 15 * 60_000;

/** `PUT /v1/me/browser-lock`: this browser only. */
export const browserLockSetSchema = z.object({ on: z.boolean() }).strict();
export type BrowserLockSet = z.infer<typeof browserLockSetSchema>;

/** `POST /v1/me/browser-lock/open`: the PIN, or the code from `POST /v1/me/browser-lock/code`. */
export const browserLockOpenSchema = z.union([
  z.object({ pin: withdrawalPinSchema }).strict(),
  z.object({ emailCode: z.string().regex(/^\d{6}$/) }).strict(),
]);
export type BrowserLockOpen = z.infer<typeof browserLockOpenSchema>;

/** `GET /v1/me/browser-lock`, which a locked browser may ask too. */
export interface BrowserLockView {
  /** This browser locks when it is left. */
  on: boolean;
  locked: boolean;
  /** Whose account it is: `@handle`, or a login with no page's email, mostly hidden. */
  who: string;
  /**
   * Whether the withdrawal PIN can open it: `locked` after five wrong tries, `none` with no PIN set
   * (or its switch off). An emailed code always can.
   */
  pin: 'ready' | 'locked' | 'none';
}

/** `PUT /v1/me/browser-lock` and `POST /v1/me/browser-lock/active`: whether this browser's lock is on. */
export interface BrowserLockOn {
  on: boolean;
}
