import '~/native/boot';
import { waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Platform } from 'react-native';
import { answer, APP, forgetAnswers, HOOK } from './developers-help';
import { open, wordsOn } from './open';
beforeEach(() => localStorage.removeItem('tipme-developer-mode'));
afterEach(forgetAnswers);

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
