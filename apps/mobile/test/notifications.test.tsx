import '~/native/boot';
import { apiFetch } from '@/lib/session-client';
import { open, wordsOn } from './open';

test('seen notifications count as read, and stay marked as new while the page is open', async () => {
  const screen = await open('/dashboard/notifications');
  await screen.findAllByText(/You got a tip/);
  expect(screen.getAllByLabelText('new').length).toBeGreaterThan(0);
  expect(await apiFetch('/v1/me/notifications?unreadOnly=1')).toMatchObject({
    ok: true,
    data: [],
  });
  expect(wordsOn(screen)).not.toContain('nothing was saved');
});
