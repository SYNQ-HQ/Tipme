import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import * as Clipboard from 'expo-clipboard';
import { screen } from 'expo-router/testing-library';
import { Platform } from 'react-native';
import { firstCall } from '@/lib/redesign-developers';
import {
  answer,
  APP,
  button,
  forgetAnswers,
  HOOK,
  press,
  type,
  watch,
} from './developers-help';
import { open, wordsOn } from './open';

// The iPhone's own tip button is tested in tip-button.ios.test.tsx.
const onAndroid = Platform.OS === 'ios' ? test.skip : test;
beforeEach(() => localStorage.removeItem('tipme-developer-mode'));
afterEach(forgetAnswers);

const steps = {
  testKey: true,
  testCall: false,
  testCheckoutPaid: false,
  testEndpoint: false,
  liveKey: false,
};

// On the iPhone only the tip button's page is told here: the rest have tests of their own.
const FACTS: [string, string[]][] = [
  ['', ['Get set up', 'Go live', 'Make a live key', 'Guides', 'Webhooks']],
  ['/keys', ['Make a test key', 'Bookings site', 'Used today', '1 key turned']],
  ['/webhooks', ['Bookings server', 'On', 'Turned off by TipMe']],
  ['/log', ['126', 'POST /v1/checkouts', '201', '184 ms', 'More filters']],
  ['/usage', ['Now, in Test', 'Calls a minute', '4  of 60', 'What each plan']],
  [
    '/button',
    Platform.OS === 'ios'
      ? ['Tip Adaeze', 'Most websites', 'Copy code']
      : ['Tip Adaeze', 'How to add it', 'data-tipme', 'Style'],
  ],
  ['/apps', ['Bridal Bookings', '42 people connected', 'Not reviewed']],
  ['/apps/new', ['Make an app', 'What kind?', 'Your fee on each tip']],
  [`/apps/${APP}`, ['Bridal Bookings', 'Reviewed', 'Delete this app']],
  [`/apps/${APP}?tab=review`, ['Anyone can connect it']],
  [`/apps/${APP}?tab=earnings&view=fees`, ['Every fee', '@tobi', 'Download']],
  [`/webhooks?id=${HOOK}`, ['Send a test event', 'Sent in the last 30 days']],
];
test.each(
  FACTS.filter(([path]) => Platform.OS !== 'ios' || path === '/button'),
)('/dashboard/developers%s says its main facts', async (path, facts) => {
  await open(`/dashboard/developers${path}`);
  await waitFor(() => {
    const said = `${wordsOn(screen)} ${labels()}`;
    for (const fact of facts) expect(said).toContain(fact);
  });
});
/** What a screen reader is told that is not written. */
const labels = () =>
  screen
    .root!.queryAll((node) => Boolean(node.props.accessibilityLabel))
    .map((node) => String(node.props.accessibilityLabel))
    .join(' ');

test('Developers that isn’t open here says so and offers nothing', async () => {
  answer('GET', '/overview', () => ({ status: 404, error: { code: 'X' } }));
  await open('/dashboard/developers/keys');
  await screen.findByText('Developer tools aren’t open yet');
  expect(screen.queryByRole('tab')).toBeNull();
  expect(screen.queryByRole('radio')).toBeNull();
});

onAndroid(
  'Live can’t be chosen while it is closed, and Apps isn’t offered while it is',
  async () => {
    localStorage.setItem('tipme-developer-mode', 'live');
    answer('GET', '/overview', () => ({
      data: { modes: { test: true, live: false }, oauthApps: false, steps },
    }));
    await open('/dashboard/developers/keys?make=live');
    await screen.findByText('Bookings site');
    expect(wordsOn(screen)).toContain('Live isn’t open yet. Test works fully.');
    expect(screen.getByRole('radio', { name: 'Live' })).toBeDisabled();
    expect(screen.queryByRole('tab', { name: 'Apps' })).toBeNull();
    // The link asked for a live key: no form opens for one that can't be made.
    expect(screen.queryByLabelText('Name')).toBeNull();
  },
);

onAndroid(
  'the step to do next is the only one that says how, and its code is copied whole',
  async () => {
    answer('GET', '/overview', () => ({
      data: { modes: { test: true, live: true }, oauthApps: true, steps },
    }));
    const copy = jest
      .spyOn(Clipboard, 'setStringAsync')
      .mockResolvedValue(true);
    await open('/dashboard/developers');
    await screen.findByLabelText('Make your first call. Do this now');
    expect(screen.queryByText('Live keys take real money.')).toBeNull();
    await press('Copy');
    await screen.findByRole('button', { name: 'Copied' });
    expect(copy).toHaveBeenCalledWith(firstCall);
    copy.mockRestore();
  },
);

onAndroid(
  'Start opens the form on the tab it belongs to, in the right mode',
  async () => {
    await open('/dashboard/developers');
    await press('Make a live key');
    await screen.findByLabelText('Name');
    expect(wordsOn(screen)).toContain('We’ll email you a code first.');
    expect(screen.getByRole('tab', { name: 'Keys' })).toBeSelected();
    expect(screen.getByRole('radio', { name: 'Live' })).toBeChecked();
  },
);

onAndroid(
  'the log is narrowed by the server, and a request id is checked first',
  async () => {
    const asked = watch('GET', '/requests');
    await open('/dashboard/developers/log');
    await fireEvent.press(
      await screen.findByRole('radio', { name: 'Refused' }),
    );
    await waitFor(() => expect(wordsOn(screen)).not.toContain('201'));
    expect(asked.mock.lastCall[0].query.get('status')).toBe('4xx');
    const before = asked.mock.calls.length;
    await type('Request id', 'req_nope');
    await fireEvent(screen.getByLabelText('Request id'), 'submitEditing');
    await screen.findByText(/A request id starts with req_/);
    expect(asked).toHaveBeenCalledTimes(before);
  },
);

onAndroid(
  'a longer time shows more calls, and older ones follow the ones shown',
  async () => {
    const rows = () => wordsOn(screen).match(/req_demo\d+/g)?.length;
    await open('/dashboard/developers/log');
    await waitFor(() => expect(rows()).toBe(34));
    expect(screen.queryByRole('button', { name: 'Show older' })).toBeNull();
    await press('More filters');
    await fireEvent.press(
      await screen.findByRole('radio', { name: 'Last 30 days' }),
    );
    await press('Show');
    await waitFor(() => expect(rows()).toBe(50));
    await waitFor(() => expect(wordsOn(screen)).toContain('Filters, 1 on'));
    await press('Show older');
    await waitFor(() => expect(rows()).toBe(100));
  },
);

onAndroid(
  'a webhook address that isn’t https is refused in words, and the form keeps it',
  async () => {
    await open('/dashboard/developers/webhooks?add=test');
    await type('Address', 'http://bookings.example.com');
    await press('Add it');
    await screen.findByText(/Use an https address on the standard port/);
    expect(screen.getByLabelText('Address')).toHaveProp(
      'value',
      'http://bookings.example.com',
    );
  },
);

onAndroid('a webhook is deleted only after it is asked about', async () => {
  const asked = watch('DELETE', `/webhook-endpoints/${HOOK}`);
  await open(`/dashboard/developers/webhooks?id=${HOOK}`);
  await press(/^Delete/);
  await screen.findByText('Delete this webhook?');
  await press('Keep it');
  expect(asked).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(screen.queryByText('Delete this webhook?')).toBeNull(),
  );
  await press(/^Delete/);
  await screen.findByText('Delete this webhook?');
  await fireEvent.press(
    screen.getAllByRole('button', { name: 'Delete' }).at(-1)!,
  );
  await waitFor(() => expect(asked).toHaveBeenCalledTimes(1));
  await waitFor(() =>
    expect(screen).toHavePathname('/dashboard/developers/webhooks'),
  );
});

onAndroid('an app is deleted only once its exact name is typed', async () => {
  const asked = watch('DELETE', `/apps/${APP}`);
  await open(`/dashboard/developers/apps/${APP}`);
  await press('Delete this app');
  await screen.findByText(/45 connections end at once/);
  await type('Type Bridal Bookings to delete it', 'bridal bookings');
  await press('Delete');
  await screen.findByText('Type the app’s name exactly as it is.');
  expect(asked).not.toHaveBeenCalled();
});

onAndroid(
  'the tip button’s code follows what is chosen, and waits for a mistake to be put right',
  async () => {
    await open('/dashboard/developers/button?tab=link');
    await screen.findByText('https://www.usetipme.xyz/@adaeze');
    await type('Name for this place, if you like', 'two words!');
    expect(button('Copy the link')).toBeDisabled();
    await type('Name for this place, if you like', 'website');
    await screen.findByText(/src=website/);
    expect(button('Copy the link')).toBeEnabled();
  },
);
