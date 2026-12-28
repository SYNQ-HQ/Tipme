import '~/native/boot';
import { act, fireEvent } from '@testing-library/react-native';
import { json, refused, stubServer } from './growing-server';
import { open, wordsOn } from './open';

const server = stubServer();
const SEND = 'POST /v1/me/support';

test('a request is sent once, then said to be sent', async () => {
  const screen = await open('/dashboard/help');
  await screen.findByText('Your requests');
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
  await screen.findByText('Tell us what happened.');
  expect(server.sent).toEqual([]);

  await fireEvent.changeText(
    screen.getByLabelText('Tell us what happened'),
    'My withdrawal is late.',
  );
  const send = screen.getByRole('button', { name: 'Send' });
  await act(async () => {
    fireEvent.press(send);
    fireEvent.press(send);
  });
  await screen.findByText('We’ll reply by email.');
  expect(server.sent).toEqual([
    {
      url: '/v1/me/support',
      body: { topic: 'withdrawal', body: 'My withdrawal is late.' },
    },
  ]);
  expect(wordsOn(screen)).toContain('Waiting');
});

test('a refusal keeps what was typed and never says Sent', async () => {
  server.answers = { [SEND]: () => refused('SUPPORT_TOO_MANY_OPEN', 409) };
  const screen = await open('/dashboard/help');
  await fireEvent.changeText(
    await screen.findByLabelText('Tell us what happened'),
    'One more thing',
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
  await screen.findByText(
    'You have 3 requests waiting. We’ll answer those first.',
  );
  expect(screen.getByLabelText('Tell us what happened').props.value).toBe(
    'One more thing',
  );
  expect(wordsOn(screen)).not.toContain('We’ll reply by email.');
});

test('What’s new lists the updates by day, or says there are none', async () => {
  const screen = await open('/dashboard/whats-new');
  await screen.findByText('Print your code as a table tent or a sticker.');
  expect(wordsOn(screen)).toContain('22 December');
  server.answers = {
    'GET /v1/me/whats-new': () => json({ data: { entries: [], unseen: 0 } }),
  };
  const none = await open('/dashboard/whats-new');
  await none.findByText('Nothing new yet');
});
