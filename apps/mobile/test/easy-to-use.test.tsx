import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { offerNoMore } from '~/alerts/alerts';
import { say } from '~/ui/toast';
import { json, refused, stubServer } from './growing-server';
import me from './made-up/data/me.json';
import { open, wordsOn } from './open';
import { button, press } from './seen';

// "Is TipMe easy to use?" on Home (the board, batch 46): the website's three questions, for the people in the
// trial, with answers that say they are about the app.
const server = stubServer();
const ASK = 'GET /v1/me/dashboard-trial/app';
const SEND = 'POST /v1/me/dashboard-trial/answers';
const asks = () => json({ data: { ask: true } });
beforeEach(() => {
  localStorage.clear();
  say('');
  offerNoMore('adaeze');
  server.answers[ASK] = asks;
});
const page = () => wordsOn(screen).replace(/\s+/g, ' ');
const says = (one: string) =>
  waitFor(() => expect(page()).toContain(one), { timeout: 5000 });
const TITLE = 'Is TipMe easy to use?';
const home = async () => {
  await open('/dashboard');
  await screen.findAllByText(/Femi/);
};
const sent = (path: string) =>
  server.sent.filter(({ url }) => url === `/v1/me/dashboard-trial/${path}`);
const tick = async (name: string) =>
  fireEvent.press(await screen.findByRole('checkbox', { name }));

test('three questions, sent as being about the app, and thanked', async () => {
  await home();
  await says(`${TITLE} 3 short questions. They help us make it easier.`);
  await waitFor(() => expect(sent('shown')).toHaveLength(1));
  expect(sent('shown')[0]!.body).toEqual({ card: 'three' });
  await press('Answer');
  await says('How easy is it?');
  await says(
    'Only the TipMe team sees this. Leave out bank details and your PIN.',
  );
  // Only the first one is needed.
  expect(await button('Send')).toBeDisabled();
  await fireEvent.press(await screen.findByRole('radio', { name: 'Okay' }));
  await tick('Nothing was hard');
  await tick('Adding my bank');
  await tick('Withdrawing money');
  expect(
    screen.getByRole('checkbox', { name: 'Nothing was hard' }),
  ).not.toBeChecked();
  await fireEvent.changeText(
    screen.getByLabelText('Your words'),
    ' Show me where. ',
  );
  server.answers[SEND] = () => json({ data: { saved: true } });
  await press('Send');
  await says('Thank you');
  expect(sent('answers')).toEqual([
    {
      url: '/v1/me/dashboard-trial/answers',
      body: {
        card: 'three',
        dashboard: 'app',
        ease: 'okay',
        hard: ['add_bank', 'withdraw'],
        comment: 'Show me where.',
      },
    },
  ]);
  await press('Done');
  await waitFor(() => expect(page()).not.toContain(TITLE));
});

test('“Not now” puts it away for good', async () => {
  await home();
  await says(TITLE);
  await press('Not now');
  await waitFor(() => expect(page()).not.toContain(TITLE));
  expect(sent('not-now')).toEqual([
    { url: '/v1/me/dashboard-trial/not-now', body: { card: 'three' } },
  ]);
});

test('answers that didn’t reach TipMe are still there to send again', async () => {
  server.answers[SEND] = () => refused('INTERNAL_ERROR');
  await home();
  await press('Answer');
  await fireEvent.press(await screen.findByRole('radio', { name: 'Hard' }));
  await press('Send');
  await says('That didn’t send. Your answers are still here.');
  expect(screen.getByRole('radio', { name: 'Hard' })).toBeChecked();
  server.answers[SEND] = () => json({ data: { saved: true } });
  await press('Send');
  await says('Thank you');
  expect(sent('answers')).toHaveLength(2);
});

test('closed half way, what was answered is kept', async () => {
  await home();
  await press('Answer');
  await fireEvent.press(await screen.findByRole('radio', { name: 'Easy' }));
  await press('Close');
  await press('Answer');
  expect(await screen.findByRole('radio', { name: 'Easy' })).toBeChecked();
});

describe('it isn’t there', () => {
  const none = async () => {
    await home();
    await waitFor(() => expect(page()).toContain('Recent tips'));
    expect(page()).not.toContain(TITLE);
    expect(sent('shown')).toEqual([]);
  };
  test('for anyone who isn’t asked', async () => {
    server.answers[ASK] = () => json({ data: { ask: false } });
    await none();
  });
  test('where TipMe’s server doesn’t know it yet', async () => {
    server.answers[ASK] = () => refused('NOT_FOUND', 404);
    await none();
  });
  test('while something is wrong with their money', async () => {
    const mine = me['/v1/me/profile'].data;
    server.answers['GET /v1/me/profile'] = () =>
      json({ data: { ...mine, suspended: true, suspendedReason: 'review' } });
    await none();
  });
});
test('one question at a time: it comes before a suggestion', async () => {
  server.answers['GET /v1/me/suggestions?pro=phone'] = () =>
    json({
      data: {
        home: { kind: 'first_code', daysTipped: 21, days: 30 },
        priceMinor: null,
        team: false,
      },
    });
  await home();
  await says(TITLE);
  expect(page()).not.toContain('You were tipped on 21');
  await press('Not now');
  await says('You were tipped on 21');
});
