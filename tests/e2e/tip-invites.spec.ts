import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { tipFromProfile } from '../shared/tip-flow';
import {
  allowClipboard,
  codeEmails,
  expectAccessible,
  identity,
  readClipboard,
  signUpRecipient,
} from './helpers';
import { sql } from './ops-helpers';
import { askForCode, joinWithEmail } from './redesign-join';
import { redesignOn } from './redesign-preview';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// Inviting someone who isn't on TipMe to get a tip (batch 18, approved 28 Dec 2026), behind the
// tip_invites switch. @alone: the switch changes what every page nobody has, and every receipt, shows.
// The rules (limits, races, deleting the email, reports, paused accounts) are covered by
// packages/database/test/integration/tip-invites.test.mjs and tests/integration/tip-invites-api.test.mjs.

test.describe.configure({ mode: 'serial', timeout: 240_000 });

const PHONE = { width: 390, height: 844 };
const LONG = 'Oluwadamilola Oluwaseunfunmi Adebayo-Ogunlesi';
const h1 = (page: Page, name: string | RegExp) =>
  page.getByRole('heading', { level: 1, name });
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name });
const link = (page: Page, name: string | RegExp) =>
  page.getByRole('link', { name });

/** A process keeps its switches for 15 seconds, and nothing outside the worker says what it holds. */
let changedAt = 0;
const workerKnows = () =>
  expect
    .poll(() => Date.now() - changedAt, { timeout: 20_000 })
    .toBeGreaterThan(15_500);

async function setInvites(on: boolean) {
  if (on)
    await sql(
      `INSERT INTO feature_switches (key, enabled, source, changed_at, reason)
       VALUES ('tip_invites', true, 'staff', now(), 'e2e: invites')
       ON CONFLICT (key) DO UPDATE SET enabled = true, source = 'staff'`,
    );
  else await sql(`DELETE FROM feature_switches WHERE key = 'tip_invites'`);
  changedAt = Date.now();
  await expect
    .poll(
      async () => {
        const response = await fetch(`${API_ORIGIN}/health/release`);
        const { data } = (await response.json()) as {
          data: { tipInvites: boolean };
        };
        return data.tipInvites;
      },
      { timeout: 40_000, intervals: [1000] },
    )
    .toBe(on);
  // The website keeps its own answer for up to 15 seconds.
  await expect
    .poll(
      async () =>
        (await (await fetch(`${WEB_ORIGIN}/invite`)).text()).includes(
          'Invites are closed right now',
        ),
      { timeout: 40_000, intervals: [1000] },
    )
    .toBe(!on);
}

/** Every width, light and dark: no sideways scroll, big enough to tap, readable, and no wrong words. */
async function sound(page: Page, name: string) {
  const words = (await page.getByRole('main').innerText()).toLowerCase();
  for (const partner of ['bachs', 'paystack', 'flutterwave', 'monnify'])
    expect(words, name).not.toContain(partner);
  expect(words, name).not.toMatch(/!|money is waiting|waiting for you/);
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              document.documentElement.scrollWidth <=
              document.documentElement.clientWidth,
          ),
        `${name} ${width}`,
      )
      .toBe(true);
    // A link inside the message is part of its sentence.
    const small = await page
      .locator(
        '.pub :is(a, button, .tm-input, .pub-inv-amounts__row label):visible',
      )
      .evaluateAll((all) =>
        all
          .filter(
            (one) =>
              one.getBoundingClientRect().height < 43.5 &&
              !one.closest('.pub-inv-message'),
          )
          .map((one) => one.textContent),
      );
    expect(small, `${name} ${width}`).toEqual([]);
  }
  for (const colorScheme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme });
    await expectAccessible(page);
  }
  await page.setViewportSize(PHONE);
}

const allow = (page: Page) => ({
  'access-control-allow-origin': new URL(page.url()).origin,
  'access-control-allow-credentials': 'true',
  'access-control-allow-headers': '*, content-type, x-tipme-csrf',
  'access-control-allow-methods': '*',
});
/** Answers one invite route in this page, once the page is open. */
async function answer(
  page: Page,
  path: string,
  reply: { status?: number; data?: unknown; error?: string } | 'drop',
) {
  await page.route(
    (url) => url.pathname === `/v1/tip-invites${path}`,
    (route) => {
      if (route.request().method() === 'OPTIONS')
        return route.fulfill({ status: 204, headers: allow(page) });
      if (reply === 'drop') return route.abort();
      return route.fulfill({
        status: reply.status ?? 200,
        headers: allow(page),
        json: reply.error
          ? { error: { code: reply.error, message: 'x', requestId: 'x' } }
          : { data: reply.data },
      });
    },
  );
}

const inDays = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString();
const code = () => randomUUID().replaceAll('-', '').slice(0, 22);
const invite = (over: object = {}) => ({
  id: randomUUID(),
  code: code(),
  recipientName: 'Tola',
  amountMinor: '500000',
  status: 'waiting',
  endsAt: inDays(14),
  willEmail: false,
  handle: null,
  ...over,
});
const mine = (over: object = {}) => ({
  maker: { kind: 'browser', name: null },
  allowed: true,
  rules: {
    minMinor: '200000',
    amountsMinor: ['200000', '500000', '1000000'],
    days: 14,
    maxWaiting: 10,
  },
  invites: [],
  ...over,
});

/** Signs in someone who has had a code before: waits for this one, not the last one's email. */
async function signBackIn(page: Page, email: string) {
  const before = (await codeEmails(page, email)).length;
  await askForCode(page, email);
  let digits = '';
  await expect(async () => {
    const mails = await codeEmails(page, email);
    expect(mails.length).toBeGreaterThan(before);
    digits = /\b(\d{6})\b/.exec(mails[0] ?? '')?.[1] ?? '';
    expect(digits).not.toBe('');
  }).toPass({ timeout: 25_000 });
  await page.getByLabel('6-digit code').fill(digits);
  await button(page, 'Continue').click();
}

async function fillForm(page: Page, who: string, from: string) {
  await page.getByLabel('Who is it for?').fill(who);
  await page.getByRole('radio', { name: '₦5,000' }).check();
  await page.getByLabel('Your name').fill(from);
}

test.beforeEach(async ({ context, page }) => {
  await redesignOn(context);
  await page.setViewportSize(PHONE);
});
test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});
test.afterAll(async () => setInvites(false));

test('off: the pages say invites are closed, and nothing leads to them @alone', async ({
  page,
}) => {
  await setInvites(false);
  for (const path of ['/invite', `/i/${code()}`]) {
    await page.goto(path);
    await expect(h1(page, 'Invites are closed right now')).toBeVisible();
    await sound(page, path);
  }
  await page.goto('/@nobody_is_here_yet');
  await expect(h1(page, 'This page isn’t open right now')).toBeVisible();
  await expect(link(page, /Invite/)).toHaveCount(0);
});

test('made, sent, opened, signed up, ready, tipped @alone', async ({
  page,
  browser,
}, testInfo) => {
  await setInvites(true);
  const who = identity(testInfo);
  const supporterEmail = `ngozi-${randomUUID().slice(0, 8)}@example.com`;

  // From an address nobody has.
  await page.goto(`/@${who.handle}`);
  await expect(h1(page, `No one is at @${who.handle} yet`)).toBeVisible();
  await expect(link(page, 'Get this username')).toHaveAttribute(
    'href',
    `/sign-up?handle=${who.handle}`,
  );
  await sound(page, 'nobody');
  await link(page, 'Invite someone to get a tip').click();
  await expect(h1(page, 'Tip someone who isn’t on TipMe')).toBeVisible();

  await fillForm(page, 'Tola', 'Ngozi');
  await allowClipboard(page);
  await button(page, 'Make the link').click();
  await expect(h1(page, 'Now send it to Tola')).toBeFocused();
  await button(page, 'Copy the message').click();
  await expect(button(page, 'Copied')).toBeVisible();
  const message = await readClipboard(page);
  expect(message).toMatch(
    /^Hi Tola, I’d like to tip you ₦5,000 on TipMe\. Make your page here and I’ll send it: \S+\/i\/[A-Za-z0-9_-]{22}$/,
  );
  const url = message.split(' ').at(-1) as string;
  await page.getByLabel('Your email').fill(supporterEmail);
  await button(page, 'Tell me').click();
  await expect(page.getByText(`Once, at ${supporterEmail}`)).toBeVisible();
  await page.reload();
  await expect(h1(page, 'Now send it to Tola')).toBeVisible();
  await expect(page.getByText('We’ll email you')).toBeVisible();
  await expect(page.getByRole('main')).not.toContainText(supporterEmail);

  // Their own link says so.
  await page.goto(url);
  await expect(h1(page, 'This is the invite you made')).toBeVisible();

  // The person: another browser, no account.
  const theirs = await browser.newContext({ viewport: PHONE });
  await redesignOn(theirs);
  const person = await theirs.newPage();
  const html = await (await person.goto(url))!.text();
  expect(html).toMatch(/<meta name="robots" content="noindex/);
  expect(html).toMatch(/<meta name="referrer" content="no-referrer"/);
  expect(html).not.toMatch(/Ngozi|Tola|5,000/);
  await expect(h1(person, 'Ngozi wants to tip you ₦5,000')).toBeVisible();
  await expect(person.getByText('Nothing has been paid yet.')).toBeVisible();
  await sound(person, 'offer');
  await button(person, 'Make my page').click();
  await person.waitForURL(/\/sign-up\?for=tips$/);
  await person.reload();
  await joinWithEmail(person, who.email);
  await person.getByLabel('Username').fill(who.handle);
  await button(person, `Claim @${who.handle}`).click();
  await person.waitForURL(/\/dashboard\/welcome$/);

  // Used by them, and their page isn't open yet: the supporter still waits.
  await person.goto(url);
  await expect(h1(person, 'Open your page next')).toBeVisible();
  await sound(person, 'joined');
  await page.goto('/invite');
  await expect(h1(page, 'Your invites')).toBeVisible();
  await expect(link(page, 'Share Tola’s invite')).toBeVisible();

  await theirs.clearCookies({ name: 'tm-redesign' });
  await person.goto('/dashboard/settings');
  await workerKnows();
  await button(person, 'Make my page live').click();
  await expect(person.getByText('Your page is live')).toBeVisible();

  // The supporter is told once, by the email they asked for, and it is gone from the invite.
  await expect(async () => {
    expect(
      await codeEmails(page, supporterEmail, 'Tola’s page is ready'),
    ).toHaveLength(1);
  }).toPass({ timeout: 60_000 });
  const [row] = await sql<{ status: string; email_sealed: string | null }>(
    `SELECT status, email_sealed FROM tip_invites WHERE code = $1`,
    [url.split('/').at(-1)],
  );
  expect(row).toEqual({ status: 'ready', email_sealed: null });
  await redesignOn(theirs);
  await person.goto(url);
  await expect(h1(person, 'We’ve told Ngozi')).toBeVisible();
  await theirs.close();

  await page.goto('/invite');
  const tip = link(page, 'Tip ₦5,000 to Tola');
  await expect(tip).toBeVisible();
  await expect(page.getByText('Their page is ready')).toBeVisible();
  await sound(page, 'ready');
  await tip.click();
  await page.waitForURL(`**/@${who.handle}?amount=5000`);
  await expect(page.getByRole('radio', { name: /5,000/ })).toBeChecked();
});

test('someone with a page says yes on the invite; the supporter with a page is told in the bell @alone', async ({
  page,
  browser,
}, testInfo) => {
  await setInvites(true);
  // The poster-free helper signs up in today's look.
  const old = await browser.newContext();
  const supporter = await old.newPage();
  const from = await signUpRecipient(supporter, testInfo);
  await sql(
    `UPDATE profiles SET display_name = 'Ngozi' WHERE lower(handle) = $1`,
    [from.handle],
  );
  await redesignOn(old);
  await supporter.setViewportSize(PHONE);
  await supporter.goto('/invite');
  await expect(
    supporter.getByText('They’ll see it’s from Ngozi, the name on your page.'),
  ).toBeVisible();
  await expect(supporter.getByLabel('Your name')).toHaveCount(0);
  await sound(supporter, 'signed in');
  await supporter.getByLabel('Who is it for?').fill('Tola');
  await supporter.getByRole('radio', { name: 'Other' }).click();
  await expect(supporter.getByLabel('Your amount')).toBeFocused();
  await supporter.getByLabel('Your amount').fill('7,500');
  await button(supporter, 'Make the link').click();
  await expect(h1(supporter, 'Now send it to Tola')).toBeVisible();
  await expect(
    supporter.getByText('we tell you, and you pay then'),
  ).toBeVisible();
  await expect(supporter.getByLabel('Your email')).toHaveCount(0);
  const url = (await supporter
    .locator('.pub-inv-message a')
    .getAttribute('href')) as string;

  const again = await browser.newContext();
  const person = await again.newPage();
  const to = await signUpRecipient(person, testInfo);
  await redesignOn(again);
  await person.setViewportSize(PHONE);
  await again.clearCookies({ name: /session/ });
  await person.goto(url);
  await button(person, 'I already have one').click();
  await person.waitForURL(/\/sign-in$/);
  await signBackIn(person, to.email);
  // Signed in, they come back to the invite and are asked first.
  await person.waitForURL(url);
  await expect(person.getByText(`your page is @${to.handle}`)).toBeVisible();
  await sound(person, 'has a page');
  await button(person, 'Yes, tell Ngozi').click();
  await expect(h1(person, 'We’ve told Ngozi')).toBeFocused();
  await sound(person, 'told');

  await page.goto(url);
  await expect(h1(page, 'This invite has been used')).toBeVisible();
  const notices = await sql<{ title: string }>(
    `SELECT n.title FROM notifications n JOIN profiles p ON p.user_id = n.user_id
      WHERE lower(p.handle) = $1 AND n.kind = 'tip_invite_ready'`,
    [from.handle],
  );
  expect(notices).toEqual([{ title: 'Tola’s page is ready' }]);

  // The other way in: the receipt, once a tip has arrived.
  await page.goto(`/@${to.handle}`);
  await tipFromProfile(page);
  const invites = link(page, 'Invite them to TipMe');
  await expect(invites).toBeVisible({ timeout: 60_000 });
  await sound(page, 'receipt');
  await invites.click();
  await expect(h1(page, 'Tip someone who isn’t on TipMe')).toBeVisible();
  await old.close();
  await again.close();
});

test('making one: what is missing or wrong, a lost connection, and the keyboard @alone', async ({
  page,
}) => {
  await setInvites(true);
  await page.goto('/invite');
  const make = button(page, 'Make the link');
  await make.click();
  await expect(page.getByText('Add their name.')).toBeVisible();
  await expect(page.getByText('Choose an amount, or type one.')).toBeVisible();
  await expect(
    page.getByText('Add your name, so they know who it’s from.'),
  ).toBeVisible();
  await expect(page.getByLabel('Who is it for?')).toBeFocused();
  await sound(page, 'missing');

  await fillForm(page, 'www.free-money.example', 'Ngozi');
  await make.click();
  await expect(
    page.getByText('Use a name, without a link or a phone number.'),
  ).toBeVisible();
  await sound(page, 'bad name');

  // By the keyboard alone: the amounts are one stop, moved through with the arrows.
  await page.getByLabel('Who is it for?').fill('Tola');
  await page.getByLabel('Who is it for?').press('Tab');
  await expect(page.getByRole('radio', { name: '₦5,000' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('radio', { name: 'Other' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Other' })).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.type('500');
  await page.keyboard.press('Enter');
  await expect(page.getByText('The smallest tip is ₦2,000.')).toBeVisible();
  await expect(page.getByLabel('Your amount')).toBeFocused();
  await sound(page, 'too small');

  await page.getByLabel('Your amount').fill('7,500');
  await answer(page, '', 'drop');
  await make.click();
  const note = page.locator('.pub-note[role=alert]');
  await expect(note).toContainText('Your invite wasn’t made');
  await expect(note).toContainText('We couldn’t reach TipMe.');
  await expect(page.getByLabel('Your amount')).toHaveValue('7,500');
  await sound(page, 'net');
  await page.unrouteAll();

  let release = () => {};
  await page.route(
    (url) => url.pathname === '/v1/tip-invites',
    async (route) => {
      await new Promise<void>((resolve) => (release = resolve));
      await route.continue();
    },
  );
  await button(page, 'Try again').click();
  await expect(button(page, 'Making the link')).toBeDisabled();
  await sound(page, 'making');
  release();
  await expect(h1(page, 'Now send it to Tola')).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await button(page, 'Tell me').click();
  await expect(
    page.getByText('Enter your email, like name@example.com.'),
  ).toBeVisible();
  await expect(page.getByLabel('Your email')).toBeFocused();
  await sound(page, 'bad email');

  // Back to the list, and cancelled.
  await page.goto('/invite');
  await link(page, 'Share Tola’s invite').click();
  await link(page, 'Cancel this invite').click();
  await expect(h1(page, 'Cancel Tola’s invite?')).toBeFocused();
  await sound(page, 'cancel');
  await link(page, 'Keep it').click();
  await expect(h1(page, 'Your invites')).toBeVisible();
  await page.goBack();
  await button(page, 'Cancel the invite').click();
  await expect(h1(page, 'No invites waiting')).toBeVisible();
  await sound(page, 'none');
});

test('ten waiting, long names, a paused page and a list that didn’t load @alone', async ({
  page,
}) => {
  await setInvites(true);
  await page.goto('/invite');
  await expect(h1(page, 'Tip someone who isn’t on TipMe')).toBeVisible();
  const shows = async (data: object, at = '/invite') => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await answer(page, '', { data });
    await page.goto(at);
  };
  await shows(
    mine({ invites: Array.from({ length: 10 }, () => invite()) }),
    '/invite?new=1',
  );
  await expect(h1(page, 'You have 10 invites waiting')).toBeVisible();
  await sound(page, 'full');
  await link(page, 'See my invites').click();
  await expect(h1(page, 'Your invites')).toBeFocused();

  const long = invite({ recipientName: LONG, amountMinor: '123456700' });
  await shows(
    mine({
      invites: [
        invite({
          recipientName: LONG,
          amountMinor: '123456700',
          status: 'ready',
          handle: 'tola',
        }),
        invite({ status: 'ready', recipientName: 'Bisi' }),
        long,
      ],
    }),
  );
  await expect(link(page, `Tip ₦1,234,567 to ${LONG}`)).toBeVisible();
  // A page that closed again: said, with no way to tip it.
  await expect(page.getByText('Their page isn’t open right now')).toBeVisible();
  await expect(link(page, /to Bisi/)).toHaveCount(0);
  await sound(page, 'long names');
  await link(page, `Share ${LONG}’s invite`).click();
  await expect(h1(page, 'Now send it to Oluwadamilola')).toBeVisible();
  await sound(page, 'long link');

  await shows(mine({ allowed: false }));
  await expect(h1(page, 'You can’t send invites right now')).toBeVisible();
  await sound(page, 'paused');

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await answer(page, '', 'drop');
  await page.goto('/invite');
  await expect(page.locator('.pub-note[role=alert]')).toContainText(
    'We couldn’t load your invites',
  );
  await sound(page, 'list net');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await button(page, 'Try again').click();
  await expect(h1(page, 'Tip someone who isn’t on TipMe')).toBeVisible();
});

test('opening one that can’t be used, or that they don’t know @alone', async ({
  page,
}) => {
  await setInvites(true);
  await page.goto('/i/not-a-code');
  await expect(h1(page, 'We can’t find this invite')).toBeVisible();
  await sound(page, 'lost');
  await page.goto(`/i/${code()}`);
  await expect(h1(page, 'We can’t find this invite')).toBeVisible();

  const offer = {
    supporterName: 'Ngozi',
    amountMinor: '500000',
    signedIn: false,
    handle: null,
    pageLive: false,
  };
  for (const [data, title] of [
    [{ state: 'ended', supporterName: 'Ngozi', days: 14 }, /has ended$/],
    [{ state: 'used' }, 'This invite has been used'],
    [{ state: 'off' }, 'This invite was cancelled'],
    [{ state: 'paused' }, 'You can’t use this invite right now'],
    [{ state: 'self', invite: invite() }, 'This is the invite you made'],
    [
      { ...offer, state: 'mine', signedIn: true, handle: 'tola' },
      'Ngozi wants to tip you ₦5,000',
    ],
    [
      {
        ...offer,
        state: 'open',
        supporterName: 'Chukwuemeka and the whole Okonkwo family',
        amountMinor: '123456700',
      },
      /₦1,234,567$/,
    ],
  ] as const) {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await answer(page, '/open', { data });
    await page.goto(`/i/${code()}`);
    await expect(h1(page, title)).toBeVisible();
    await sound(page, String(title));
  }
  await expect(page.getByText('They decide when your page')).toBeVisible();

  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await answer(page, '/open', 'drop');
  await page.goto(`/i/${code()}`);
  await expect(h1(page, 'We couldn’t load this invite')).toBeVisible();
  await sound(page, 'not loaded');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await button(page, 'Try again').click();
  await expect(h1(page, 'We can’t find this invite')).toBeFocused();

  // "I don't know this person": the real thing.
  const theirs = code();
  await sql(
    `INSERT INTO tip_invites (id, code, browser_hash, supporter_name, recipient_name, amount_minor, ends_at)
     VALUES (gen_random_uuid(), $1, repeat('a', 64), 'Ngozi', 'Tola', 500000, now() + interval '14 days')`,
    [theirs],
  );
  await page.goto(`/i/${theirs}`);
  await button(page, 'I don’t know this person').click();
  await expect(h1(page, 'Thank you for telling us')).toBeFocused();
  await sound(page, 'reported');
  await page.reload();
  await expect(h1(page, 'This invite was cancelled')).toBeVisible();
});
