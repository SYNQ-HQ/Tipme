import type { BrowserContext, Page } from '@playwright/test';
import { REDESIGN_PREVIEW_COOKIE } from '../../apps/web/src/lib/dashboard-redesign';
import { WEB_ORIGIN } from './stack';

/**
 * The redesign in this browser only (owner, 24 Dec 2026), the dashboard and the public pages, without
 * the dashboard_redesign and public_redesign switches every test on the lane shares. The web server honours the cookie only
 * because playwright.config.ts sets DASHBOARD_REDESIGN_PREVIEW; nothing else does.
 */
export async function redesignOn(target: Page | BrowserContext) {
  const context = 'context' in target ? target.context() : target;
  await context.addCookies([
    { name: REDESIGN_PREVIEW_COOKIE, value: '1', url: WEB_ORIGIN },
  ]);
}
