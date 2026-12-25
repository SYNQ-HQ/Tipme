import type { Page, Route } from '@playwright/test';

// A tip's receipt with its status read answered here, for today's drawing of it
// (tip-receipt-poster.spec.ts) and the redesigned one (dashboard-redesign-receipt.spec.ts).

const TOKEN = 'e2e-receipt-poster-token';
export const receipt = (tipId: string) => `/tip/${tipId}#t=${TOKEN}`;

export type View = Record<string, unknown> & { state: string };

/** A receipt as the API sends it: Ada's ₦5,000 tip, in a state, with extras. */
export function view(state: string, extra: Record<string, unknown> = {}): View {
  const paid = state === 'paid';
  return {
    state,
    recipient: { handle: 'ada', displayName: 'Ada Okafor' },
    amountMinor: '500000',
    currency: 'NGN',
    completedAt: paid ? '2026-12-16T13:05:00.000Z' : null,
    reference: paid ? '7K2Q4P' : null,
    ...extra,
  };
}

const cors = (route: Route) => ({
  'access-control-allow-origin': route.request().headers()['origin'] ?? '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST',
});

/**
 * Answers the receipt's status read: each call takes the next answer (the last one repeats), a
 * view, a status code, or 'never' (the loading skeleton). The look of Ada's page is Classic unless
 * a test says otherwise.
 */
export async function answer(
  page: Page,
  ...answers: (View | number | 'never')[]
) {
  let call = 0;
  await page.route('**/v1/tips/*/status', (route) => {
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: cors(route) });
    const next = answers[Math.min(call, answers.length - 1)]!;
    call += 1;
    if (next === 'never') return;
    if (typeof next === 'number')
      return route.fulfill({
        status: next,
        headers: cors(route),
        json: { error: { code: next === 404 ? 'NOT_FOUND' : 'INTERNAL' } },
      });
    return route.fulfill({
      status: 200,
      headers: cors(route),
      json: { data: next },
    });
  });
}

/** A POST the receipt sends (the note, the stop), answered with a status: 204 is done. */
export async function answerPost(page: Page, path: string, status: number) {
  await page.route(`**/v1/tips/*/${path}`, (route) => {
    if (route.request().method() === 'OPTIONS')
      return route.fulfill({ status: 204, headers: cors(route) });
    if (status === 204) return route.fulfill({ status, headers: cors(route) });
    return route.fulfill({
      status,
      headers: cors(route),
      json: { error: { code: 'INTERNAL', message: 'x' } },
    });
  });
}
