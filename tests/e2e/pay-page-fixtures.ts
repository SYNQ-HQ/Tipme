import {
  expect,
  type FrameLocator,
  type Locator,
  type Page,
  type Route,
} from '@playwright/test';
import { API_ORIGIN, WEB_ORIGIN } from './stack';

// TipMe's own payment page with the answers of our API and of the pretend partner given here, for
// today's drawing of it (own-checkout-page.spec.ts) and the redesigned one
// (dashboard-redesign-pay.spec.ts).

export const ID = '7f0c1a52-3b0a-4a7e-9d33-0a6f2b1c9d11';
const SECRET = `mock_secret_pretend_${'a1'.repeat(16)}`;
export const PARTNER_PAGE = `${WEB_ORIGIN}/mock-checkout/partner-page`;
export const EMAIL = 'tobi@example.com';

type Data = Record<string, unknown>;
type Refusal = { status: number; code: string };
type Answer = Data | Refusal | 'never' | 'offline';
export type Answers = Answer | ((call: number) => Answer);

const inMinutes = (minutes: number) =>
  new Date(Date.now() + minutes * 60_000).toISOString();

/** What our API says about the tip: Ada's ₦5,000 from Tobi. */
export const tip = (extra: Data = {}): Data => ({
  state: 'waiting',
  recipient: { handle: 'ada', displayName: 'Ada' },
  currency: 'NGN',
  amountMinor: '500000',
  totalMinor: '500000',
  supporterLabel: 'Tobi',
  methods: ['bank_transfer', 'card'],
  now: new Date().toISOString(),
  payment: { open: false, ui: null, expiresAt: null },
  scriptUrl: '/v1/mock-provider/browser/script.js',
  ...extra,
});
export const opened = { ui: 'embedded', clientSecret: SECRET, expiresAt: null };
export const refused = (status: number, code: string): Refusal => ({
  status,
  code,
});

/** What the pretend partner says about the payment. */
export const payment = (extra: Data = {}): Data => ({
  status: 'open',
  amount: '5000.000000000000000000',
  currency: 'NGN',
  paymentMethods: ['bank_transfer', 'card'],
  email: null,
  instructions: null,
  ...extra,
});
export const account = (minutes: number): Data => ({
  type: 'bank_transfer',
  bank: 'Example Bank',
  accountNumber: '0000000000',
  accountName: 'Example account name',
  amount: '5000.000000000000000000',
  currency: 'NGN',
  expiresAt: inMinutes(minutes).replace('Z', ''),
});

const cors = (route: Route) => ({
  'access-control-allow-origin': route.request().headers()['origin'] ?? '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST',
});
/** Also for a gift's payment page (gift-own-page.spec.ts). */
export async function give(route: Route, answers: Answers, call: number) {
  if (route.request().method() === 'OPTIONS')
    return route.fulfill({ status: 204, headers: cors(route) });
  const answer = typeof answers === 'function' ? answers(call) : answers;
  if (answer === 'never') return;
  if (answer === 'offline') return route.abort('internetdisconnected');
  const { status, code } = answer as Refusal;
  if (typeof status === 'number')
    return route.fulfill({
      status,
      headers: cors(route),
      json: { error: { code, message: code } },
    });
  return route.fulfill({
    status: 200,
    headers: cors(route),
    json: { data: answer },
  });
}

export interface World {
  view?: Answers;
  open?: Answers;
  status?: Answers;
  read?: Answers;
  confirm?: Answers;
  verify?: Answers;
  cancel?: Answers;
  look?: { style: string; css: string; preload: string | null } | null;
  token?: boolean;
  flag?: 'transfer' | 'accepted';
  /** The email the page before left for someone signed in (lib/pay/own-email.ts). */
  email?: string;
}

/** Answers everything the page asks, then opens it as the tip form does: with its token kept. */
export async function visit(page: Page, world: World = {}) {
  const on = async (path: string, answers: Answers) => {
    let call = 0;
    await page.route(`${API_ORIGIN}${path}`, (route) =>
      give(
        route,
        answers,
        route.request().method() === 'OPTIONS' ? call : call++,
      ),
    );
  };
  let views = 0;
  let opens = 0;
  await page.route(`${API_ORIGIN}/v1/tips/${ID}/payment`, (route) =>
    route.request().method() === 'POST'
      ? give(route, world.open ?? opened, opens++)
      : give(
          route,
          world.view ?? tip(),
          route.request().method() === 'GET' ? views++ : views,
        ),
  );
  await on(`/v1/tips/${ID}/status`, world.status ?? { state: 'waiting' });
  const partner = '/v1/mock-provider/browser';
  await on(`${partner}/read`, world.read ?? payment());
  await on(`${partner}/email`, { saved: true });
  await on(`${partner}/confirm`, world.confirm ?? 'never');
  await on(`${partner}/verify`, world.verify ?? 'never');
  await on(`${partner}/cancel`, world.cancel ?? { cancelled: true });
  await page.route('**/api/receipt-look/**', (route) =>
    route.fulfill({ status: 200, json: { data: world.look ?? null } }),
  );
  await page.addInitScript(
    ([id, token, flag, email]) => {
      if (email) sessionStorage.setItem(`tipme.email.${id}`, email);
      if (token) sessionStorage.setItem(`tipme.token.${id}`, 'token-1');
      if (flag) sessionStorage.setItem(`tipme.pay.${id}`, flag);
    },
    [ID, world.token !== false, world.flag ?? '', world.email ?? ''] as const,
  );
  await page.goto(`/pay/${ID}`);
}

export const at = (page: Page, stage: string) =>
  expect(page.locator(`[data-pay="${stage}"]`)).toBeVisible();

export const pay = (page: Page) =>
  page.getByRole('button', { name: 'Pay ₦5,000' });
export const emailField = (page: Page) =>
  page.getByLabel('Email for this payment');
export const box = (page: Page, title: string): FrameLocator =>
  page.frameLocator(`iframe[title="${title}"]`);

export async function fillCard(page: Page, number = '4242 4242 4242 4242') {
  await box(page, 'Card number').getByLabel('Card number').fill(number);
  await box(page, 'Expiry date').getByLabel('Expiry date').fill('12 / 30');
  await box(page, 'Security code').getByLabel('Security code').fill('123');
}
export async function payByCard(page: Page, number?: string) {
  await at(page, 'form');
  await emailField(page).fill(EMAIL);
  await fillCard(page, number);
  await pay(page).click();
}
export async function showAccount(page: Page) {
  await at(page, 'form');
  await emailField(page).fill(EMAIL);
  await page.getByRole('radio', { name: 'Bank transfer' }).check();
  await page.getByRole('button', { name: 'Show account details' }).click();
}

/** The colour really on screen at a frame's top left corner. */
export async function cornerOf(page: Page, frame: Locator) {
  const at = (await frame.boundingBox())!;
  const png = await page.screenshot({
    clip: {
      x: Math.ceil(at.x) + 1,
      y: Math.ceil(at.y) + 1,
      width: 1,
      height: 1,
    },
  });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const paint = document.createElement('canvas').getContext('2d')!;
    paint.drawImage(image, 0, 0);
    return `#${[...paint.getImageData(0, 0, 1, 1).data]
      .slice(0, 3)
      .map((part) => part.toString(16).padStart(2, '0'))
      .join('')}`;
  }, png.toString('base64'));
}
