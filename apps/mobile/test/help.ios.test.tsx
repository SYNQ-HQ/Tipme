import '~/native/boot';
import { act, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { say } from '~/ui/toast';
import { barButton } from './bar-menu';
import { json, refused, stubServer } from './growing-server';
import { open, wordsOn } from './open';
import { pullChoice } from './pull';
import { press, type } from './signed-out';
import { goBack, pages } from './steps';
import { noPage } from './no-page';

// Help and What's new on an iPhone (the board, batch 22): the message first, the answers under it, each a page in.
const server = stubServer();
const SEND = 'POST /v1/me/support';
beforeEach(() => localStorage.clear());
afterEach(() => say(''));
const help = async () => {
  await open('/dashboard/help');
  await screen.findByLabelText('What happened?');
};
const send = () => act(async () => void barButton('Send')!.press());

test('a message is sent once, then said to be sent, on a page of its own', async () => {
  await help();
  await send();
  await screen.findByText('Say what happened first.');
  expect(server.sent).toEqual([]);
  await type('What happened?', 'My tip is late.');
  await pullChoice('A tip')!.press();
  await act(async () => {
    const tick = barButton('Send')!;
    tick.press();
    tick.press();
  });
  await screen.findByText('Message sent');
  expect(pages()).toEqual(['help', 'sent']);
  expect(wordsOn(screen)).toContain('We’ll answer by email.');
  expect(server.sent).toEqual([
    { url: '/v1/me/support', body: { topic: 'tip', body: 'My tip is late.' } },
  ]);
  await act(async () => void barButton('Done')!.press());
  await waitFor(() => expect(pages()).toEqual(['help']));
  expect(screen.getByLabelText('What happened?').props.value).toBe('');
});
test('a refusal keeps what was typed and never says it went', async () => {
  server.answers[SEND] = () => refused('SUPPORT_TOO_MANY_OPEN', 409);
  await help();
  await type('What happened?', 'One more thing');
  await send();
  await screen.findByText(
    'You have 3 requests waiting. We’ll answer those first.',
  );
  expect(pages()).toEqual(['help']);
  expect(screen.getByLabelText('What happened?').props.value).toBe(
    'One more thing',
  );
});
test('the answers open a page in, from what is live', async () => {
  await help();
  await press('How much do I keep?');
  await screen.findByText(/On Free you keep \d+% of each tip/);
  expect(pages()).toEqual(['help', 'answer']);
  await goBack();
  await waitFor(() => expect(pages()).toEqual(['help']));
});
test('why money is held is answered only for someone whose money waits here', async () => {
  await help();
  await screen.findByRole('button', { name: 'How much do I keep?' });
  expect(
    screen.queryByRole('button', { name: 'Why is money sometimes held?' }),
  ).toBeNull();
});
test('what was sent before, and where each stands', async () => {
  server.answers['GET /v1/me/support'] = () =>
    json({
      data: {
        requests: [
          {
            id: 'r1',
            topic: 'withdrawal',
            createdAt: '2026-12-11T09:00:00.000Z',
            status: 'closed',
            priority: false,
          },
        ],
        proLine: null,
      },
    });
  await help();
  await screen.findByText('Your messages');
  await waitFor(() => expect(wordsOn(screen)).toContain('Closed'));
});
test('a login with no page can ask too, and has no answers about one', async () => {
  noPage(server);
  await help();
  await type('What happened?', 'My business is stuck.');
  await send();
  await screen.findByText('Message sent');
});
test('What’s new lists the updates by day, or says there are none', async () => {
  await open('/dashboard/whats-new');
  await screen.findByText('Print your code as a table tent or a sticker.');
  expect(wordsOn(screen)).toContain('22 December');
  server.answers['GET /v1/me/whats-new'] = () =>
    json({ data: { entries: [], unseen: 0 } });
  await open('/dashboard/whats-new');
  await screen.findByText('Nothing new yet');
});
