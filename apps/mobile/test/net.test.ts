jest.mock('~/native/config', () => ({
  API_ORIGIN: 'https://api.test',
  WEB_ORIGIN: 'https://web.test',
  DEMO_ORIGIN: 'https://demo.tipme.invalid',
  HAS_SERVER: true,
}));
import { setDemo } from '~/demo/mode';
import { forApi, installFetch } from '~/native/net';
import '~/native/boot';

const calls: [string, RequestInit | undefined][] = [];
beforeEach(() => {
  calls.length = 0;
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    return new Response('{}');
  }) as typeof fetch;
  installFetch();
  setDemo(false);
});

test('a change names the website it belongs to and keeps its own headers; a read adds nothing', () => {
  expect(
    forApi('https://api.test/v1/x', {
      method: 'POST',
      headers: { 'x-tipme-csrf': '1' },
    }).headers,
  ).toEqual({
    'x-tipme-csrf': '1',
    origin: 'https://web.test',
  });
  const read = { headers: { a: 'b' } };
  expect(forApi('https://api.test/v1/x', read)).toBe(read);
});
test('only TipMe hears where the app comes from', async () => {
  await fetch('https://elsewhere.test/hook', { method: 'POST' });
  expect(calls[0]?.[1]).toEqual({ method: 'POST' });
  await fetch('https://api.test.example.com/v1/x', { method: 'POST' });
  expect(calls[1]?.[1]).toEqual({ method: 'POST' });
});
test('the demo never reaches a server, not even with a change', async () => {
  setDemo(true);
  await fetch('https://api.test/v1/me/withdrawals', {
    method: 'POST',
    body: '{}',
  });
  await fetch('https://api.test/v1/me/profile');
  expect(calls).toEqual([]);
});
