import '~/native/boot';
import type { MyPro } from '@tipme/contracts';
import { apiFetch } from '@/lib/session-client';
import { json, stubServer } from './growing-server';
import { open } from './open';

jest.mock('~/pro/buying', () => ({
  PRO_BUYING: 'off',
  openCheckout: () => Promise.reject(new Error('nothing is sold here')),
}));
const server = stubServer();

test('with buying off, the plan is shown and nothing sells it', async () => {
  const pro = await apiFetch<MyPro>('/v1/me/pro');
  const profile = await apiFetch<object>('/v1/me/profile');
  if (!pro.ok || !profile.ok) throw new Error('the demo has no plan');
  server.answers = {
    'GET /v1/me/profile': () =>
      json({ data: { ...profile.data, plan: 'free' } }),
    'GET /v1/me/pro': () =>
      json({
        data: { ...pro.data, plan: 'free', source: null, current: null },
      }),
  };
  const screen = await open('/dashboard/pro');
  await screen.findByText('You can get Pro on the website.');
  expect(screen.getByText('What’s in Pro')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Get Pro' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Ask for Pro' })).toBeNull();
});
