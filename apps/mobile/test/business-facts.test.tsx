import '~/native/boot';
import { waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import type { BusinessDetail } from '@tipme/contracts';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { answerFrom } from './made-up/answer';
import { PARTS } from './made-up/parts';
import { BUSINESS } from './made-up/parts/business';
import { open, wordsOn } from './open';

const ID = BUSINESS.id;
const AT = `/dashboard/business?business=${ID}`;
const answerMadeUp = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = answerMadeUp;
  writeAmountsHidden(false);
});

type Sent = { method: string; path: string; body: Record<string, unknown> };
/** Every change asked for; `answer` speaks for the server where it answers something. */
function watch(answer?: (sent: Sent) => Promise<Response> | Response | null) {
  const asked: Sent[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const sent: Sent = {
      method,
      path: new URL(input).pathname,
      body:
        typeof init?.body === 'string'
          ? (JSON.parse(init.body) as Record<string, unknown>)
          : {},
    };
    if (method !== 'GET') asked.push(sent);
    return (await answer?.(sent)) ?? answerMadeUp(input, init);
  }) as typeof fetch;
  return asked;
}
const say = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
/** Her own business, as somebody else sees it. */
async function seenAs(change: (detail: BusinessDetail) => BusinessDetail) {
  const response = await answerFrom(PARTS, `/v1/me/businesses/${ID}`);
  const { data } = (await response.json()) as { data: BusinessDetail };
  return watch(({ method, path }) =>
    method === 'GET' && path === `/v1/me/businesses/${ID}`
      ? say(200, { data: change(data) })
      : null,
  );
}

test('the week names what each person made only where they share it', async () => {
  await open(`${AT}&part=week`);
  await screen.findAllByText(/Zuri/);
  await waitFor(() => expect(wordsOn(screen)).toContain('₦34,800'));
  const words = wordsOn(screen);
  // Adaeze made 25,650 and hasn't shown the business.
  expect(words).not.toContain('25,650');
  expect(words).toMatch(/Private|Not shared/);
});

test('a business TipMe paused says why, and that its money waits', async () => {
  await seenAs((detail) => ({
    ...detail,
    status: 'suspended',
    suspendedReason: 'We’re checking its papers.',
  }));
  await open(AT);
  await waitFor(() =>
    expect(wordsOn(screen)).toContain(
      'We’re checking its papers. Your pages don’t take tips, and withdrawals and bank changes wait for now.',
    ),
  );
});

test('the week’s naira says when it was last added up', async () => {
  await open(`${AT}&part=week`);
  await waitFor(() =>
    expect(wordsOn(screen)).toMatch(/Amounts last updated .*once a day\./),
  );
});

test('the plan says what is paid for and what it covers', async () => {
  await open(`${AT}&part=plan`);
  await screen.findAllByText(/Business Pro/);
  await waitFor(() => expect(wordsOn(screen)).toMatch(/7\s+of 25/));
});
