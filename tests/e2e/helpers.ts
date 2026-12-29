import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  test,
  type Browser,
  type Locator,
  type Page,
} from '@playwright/test';
import { resolve } from 'node:path';
import { tipFromProfile } from '../shared/tip-flow';
import { identityMaker } from './identity';
import { beforePosterSignIn } from './poster-mode';
import { LANE } from './stack';
import { UI_CHECKS } from './ui-checks';

export { UI_CHECKS } from './ui-checks';

const UI_CHECKS_OFF =
  'skipped: TIPME_UI_CHECKS is not enforce (UI revamp, owner 10 Dec 2026)';

/** One note per test that a UI check was skipped, not one per check. */
function noteSkipped(kind: 'axe' | 'look') {
  const { annotations } = test.info();
  const type = `ui-checks: ${kind}`;
  if (!annotations.some((note) => note.type === type))
    annotations.push({ type, description: UI_CHECKS_OFF });
}

/**
 * Runs exact-look assertions (a colour, shadow, font, border, opacity, the press transform…) only
 * when TIPME_UI_CHECKS=enforce (./ui-checks.ts); otherwise skips them with a note. Only assertions
 * go inside: nothing the rest of the test needs.
 */
export async function look(check: () => unknown): Promise<void> {
  if (UI_CHECKS !== 'enforce') return noteSkipped('look');
  await check();
}

/** A direct axe run (not expectAccessible), under the same switch as expectAccessible. */
export async function withAxe(check: () => unknown): Promise<void> {
  if (UI_CHECKS !== 'enforce') return noteSkipped('axe');
  await check();
}

/**
 * Skips the current test (call it first in the body), or every test of a describe block (call it in
 * the block), whose only purpose is the exact look, unless TIPME_UI_CHECKS=enforce.
 */
export const lookOnly = () =>
  test.skip(UI_CHECKS !== 'enforce', `Exact look only: ${UI_CHECKS_OFF}`);

const wcag = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
export type AxeViolation = Awaited<
  ReturnType<AxeBuilder['analyze']>
>['violations'][number];

// The footer's giant sliding wordmark: a logo, for show only and hidden from screen readers.
const WORDMARK = '.mega';

/** axe's WCAG 2.x A/AA violations on the page as it is now (shared with the release check). */
export async function axeViolations(
  page: Page,
  exclude?: string,
): Promise<AxeViolation[]> {
  const axe = new AxeBuilder({ page }).withTags(wcag).exclude(WORDMARK);
  const { violations } = await (exclude ? axe.exclude(exclude) : axe).analyze();
  return violations;
}

/** One line per violated rule: its id and every element it flagged. */
export const violationLines = (violations: AxeViolation[]) =>
  violations.map(
    ({ id, nodes }) =>
      `${id}: ${nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );

/** No axe violations, when TIPME_UI_CHECKS=enforce (./ui-checks.ts); otherwise skipped with a note. */
export async function expectAccessible(page: Page, exclude?: string) {
  if (UI_CHECKS !== 'enforce') return noteSkipped('axe');
  // Next sends a page's title a moment after the page when someone follows a link to it.
  await expect(page).toHaveTitle(/\S/);
  expect(violationLines(await axeViolations(page, exclude))).toEqual([]);
}

/**
 * Opens an address while the page may still be on its way somewhere else. The app moves on by itself
 * after a press (to Home, or to the chosen business), and WebKit reports that late move as an
 * interruption of ours. It is let finish, then the address is opened again.
 */
export async function gotoSettled(page: Page, path: string) {
  try {
    await page.goto(path);
  } catch (error) {
    if (!/interrupted by another navigation/.test(String(error))) throw error;
    await page.waitForLoadState();
    await page.goto(path);
  }
}

const engine = (page: Page) => page.context().browser()?.browserType().name();

/**
 * The key that moves the focus to the next control of any kind. On a Mac, Safari's Tab stops only
 * at text fields and lists unless a setting is on; Option+Tab stops at links, buttons and boxes too.
 */
export const tabKey = (page: Page) =>
  process.platform === 'darwin' &&
  page.context().browser()?.browserType().name() === 'webkit'
    ? 'Alt+Tab'
    : 'Tab';

/**
 * Lets the page write the clipboard and the test read it. Chromium needs both permissions; WebKit
 * (the nightly WebKit run) has neither (granting them throws "Unknown permission") and needs none
 * to write the clipboard or paste it with Cmd/Ctrl+V.
 */
export async function allowClipboard(page: Page) {
  if (engine(page) === 'chromium')
    await page
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write']);
}

/**
 * What the clipboard holds. WebKit refuses navigator.clipboard.readText() to a page without a user
 * gesture, so there the text is pasted into a field of the test's own and read back, as a person
 * would; focus goes back where it was.
 */
export async function readClipboard(page: Page): Promise<string> {
  if (engine(page) !== 'webkit')
    return page.evaluate(() => navigator.clipboard.readText());
  await page.evaluate(() => {
    const field = document.createElement('textarea');
    field.id = 'e2e-clipboard-probe';
    field.setAttribute('aria-hidden', 'true');
    field.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    (window as { e2eFocusBefore?: Element | null }).e2eFocusBefore =
      document.activeElement;
    document.body.append(field);
    field.focus();
  });
  await page.keyboard.press('ControlOrMeta+V');
  return page.evaluate(() => {
    const field = document.getElementById(
      'e2e-clipboard-probe',
    ) as HTMLTextAreaElement;
    const text = field.value;
    field.remove();
    const before = (window as { e2eFocusBefore?: Element | null })
      .e2eFocusBefore;
    if (before instanceof HTMLElement) before.focus();
    return text;
  });
}

export const fitsViewport = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/** A unique Nigerian mobile number and handle per test (tests/e2e/identity.ts), claimed for the run. */
export const identity = identityMaker({
  claims: resolve(LANE.outputDir, 'identities'),
});

const hintOf = (email: string) => {
  const [local = '', domain = ''] = email.toLowerCase().split('@');
  return `${local.slice(0, 1)}•••@${domain}`;
};

/** Sign-in code emails (or another subject's) to this address so far, newest first. */
export async function codeEmails(
  page: Page,
  email: string,
  subject = 'Your TipMe sign-in code',
): Promise<string[]> {
  const inbox = await page.context().newPage();
  try {
    await inbox.goto('/dev/inbox');
    // The list is fetched after hydration; reading it earlier looks like an empty inbox.
    await expect(
      inbox
        .getByRole('article')
        .first()
        .or(inbox.getByText('Nothing has been sent yet.')),
    ).toBeVisible({ timeout: 10_000 });
    return await inbox
      .getByRole('article')
      .filter({ hasText: hintOf(email) })
      .filter({ hasText: subject })
      .allTextContents();
  } finally {
    await inbox.close();
  }
}

/**
 * Signs in with an email code, reading the code from the pretend inbox. `start: null` stays on
 * the page the test already opened (a sign-up card reached by clicking).
 */
export async function signInWithEmail(
  page: Page,
  email: string,
  start: string | null = '/sign-in',
) {
  // A browser showing the poster (posterOn) keeps it once signed in: the dashboard wants the
  // signed-in person on the preview list.
  await beforePosterSignIn(page, email);
  const before = (await codeEmails(page, email)).length;
  if (start !== null) await page.goto(start);
  // With business sign-up on, a plain /sign-up asks "What brings you to TipMe?" first: these
  // helpers take today's path, "Get tipped" (business-signup.spec.ts covers the question itself).
  const emailField = page.getByLabel('Email address');
  const fork = page.getByRole('radiogroup', {
    name: 'What brings you to TipMe?',
  });
  // A busy lane can take a while to draw the first page (CI burn-in: past the 5 s default).
  await expect(emailField.or(fork)).toBeVisible({ timeout: 15_000 });
  if (await fork.isVisible()) {
    await fork.getByRole('radio', { name: /^Get tipped/ }).check();
    await page.getByRole('button', { name: 'Continue' }).click();
  }
  // "Send code" is disabled until the page has hydrated (a press before that submitted the form
  // natively and dropped `next`), so wait for it before filling: a fill before hydration can be
  // lost. Fill and press again until the code step shows, in case a press is still lost; a second
  // press can send a second code, and the newest one below is the one used.
  const send = page.getByRole('button', { name: 'Send code' });
  await expect(send).toBeEnabled({ timeout: 15_000 });
  await expect(async () => {
    if (await page.getByLabel('6-digit code').isVisible()) return;
    await emailField.fill(email);
    await send.click();
    await expect(page.getByLabel('6-digit code')).toBeVisible({
      timeout: 6_000,
    });
  }).toPass({ timeout: 30_000 });
  // The worker sends it shortly after; wait for this one, not an earlier sign-in's.
  let code = '';
  await expect(async () => {
    const mails = await codeEmails(page, email);
    expect(mails.length).toBeGreaterThan(before);
    code = /\b(\d{6})\b/.exec(mails[0] ?? '')?.[1] ?? '';
    expect(code).not.toBe('');
  }).toPass({ timeout: 25_000 });
  const codeField = page.getByLabel('6-digit code');
  await codeField.fill(code);
  await page.getByRole('button', { name: 'Continue' }).click();
  // Returns at an end state, never straight after the click: the session cookie arrives with the
  // check's answer, and a caller that moves on before it lands is signed out (whats-new.spec).
  // Signed in: the code step is gone (a new page, or sign-up's handle step). Refused: the code
  // field shows its error, which some tests go on to read.
  const refused = page
    .locator('form')
    .filter({ has: codeField })
    .getByRole('alert');
  await expect
    .poll(
      async () =>
        !(await codeField.isVisible())
          ? 'signed in'
          : (await refused.isVisible())
            ? 'refused'
            : 'checking',
      { timeout: 25_000 },
    )
    .not.toBe('checking');
}

/**
 * After a claim from the screen lands on /dashboard/welcome: "@username is yours." stays until
 * the person moves on (DECISION-LOG 2026-11-15), with the welcome inert behind it. Press Continue
 * and wait for it to go. It always shows after a claim in this tab, so a missing moment fails here.
 */
export async function passClaimMoment(page: Page, handle: string) {
  const moment = page.getByRole('dialog', { name: `@${handle} is yours.` });
  await moment.getByRole('button', { name: 'Continue' }).click();
  await expect(moment).toHaveCount(0);
}

/** Signs up a new recipient, claims a handle and (optionally) makes the page live. */
export async function signUpRecipient(
  page: Page,
  testInfo: { project: { name: string }; workerIndex: number },
  { live = true }: { live?: boolean } = {},
) {
  const who = identity(testInfo);
  await signInWithEmail(page, who.email, '/sign-up');
  await page.getByLabel('Username').fill(who.handle);
  await expect(page.getByText(`@${who.handle} is available`)).toBeVisible();
  await page.getByRole('button', { name: `Claim @${who.handle}` }).click();
  // A new page lands on the welcome; these helpers continue from Settings.
  await page.waitForURL(/\/dashboard\/welcome$/);
  await passClaimMoment(page, who.handle);
  await page.goto('/dashboard/settings');
  if (live) {
    await page.getByRole('button', { name: 'Make my page live' }).click();
    await expect(page.getByText('Your page is live')).toBeVisible();
  }
  return who;
}

/** A visitor (own browser context) tips a recipient through the pretend provider. */
export async function tipAsVisitor(
  browser: Browser,
  handle: string,
  {
    amount = '2,000 NGN',
    name,
    message,
    outcome = /^Pay/,
  }: {
    amount?: string;
    name?: string;
    message?: string;
    outcome?: RegExp;
  } = {},
) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await expect(async () => {
    await page.goto(`/@${handle}`);
    await expect(page.getByRole('radio', { name: amount })).toBeVisible({
      timeout: 1000,
    });
  }).toPass({ timeout: 10_000 });
  await tipFromProfile(page, {
    amount,
    outcome,
    ...(name ? { name } : {}),
    ...(message ? { message } : {}),
  });
  await context.close();
}

/**
 * How an error reads (states plan, PR A review I2). Beside an invalid field the line is black and
 * the field carries the red edge; a line with no field edge beside it keeps the red.
 */
export const DANGER_TEXT = 'rgb(155, 40, 32)';
export const PLAIN_TEXT = 'rgb(0, 0, 0)';
export const errorColour = (line: Locator) =>
  line.evaluate((el) => getComputedStyle(el).color);
/** True when the field shows B's red edge: the inset lamp-red line on its left. */
export const hasRedEdge = (field: Locator) =>
  field.evaluate((el) =>
    /rgb\(194, 56, 44\) 3px 0px 0px 0px inset|inset 3px 0px 0px 0px rgb\(194, 56, 44\)/.test(
      getComputedStyle(el).boxShadow,
    ),
  );

/**
 * Signs out from the dashboard. With business sign-up on (the e2e stack), Sign out sits in the
 * account menu, behind the top-right button (Task D6).
 */
export async function signOutOfDashboard(page: Page) {
  await page
    .getByRole('main')
    .getByRole('button', { name: /^Account:/ })
    .click();
  await page
    .getByRole('menu')
    .getByRole('menuitem', { name: 'Sign out' })
    .click();
}

/** How well the words of one element stand out from what is painted behind them. */
export const contrast = (locator: Locator) =>
  locator.evaluate((node) => {
    const paint = document.createElement('canvas').getContext('2d', {
      willReadFrequently: true,
    })!;
    const rgba = (colour: string) => {
      paint.clearRect(0, 0, 1, 1);
      paint.fillStyle = colour;
      paint.fillRect(0, 0, 1, 1);
      return [...paint.getImageData(0, 0, 1, 1).data];
    };
    const light = ([r, g, b]: number[]) => {
      const part = (value: number) => {
        const s = value / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * part(r!) + 0.7152 * part(g!) + 0.0722 * part(b!);
    };
    let behind = [255, 255, 255];
    for (let up: Element | null = node; up; up = up.parentElement) {
      const under = rgba(getComputedStyle(up).backgroundColor);
      if (under[3]! < 255) continue;
      behind = under;
      break;
    }
    const [a, b] = [light(rgba(getComputedStyle(node).color)), light(behind)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
