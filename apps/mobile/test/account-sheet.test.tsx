import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { ActionSheetIOS, Platform } from 'react-native';
import { json, refused, stubServer } from './growing-server';
import { answerFrom } from './made-up/answer';
import me from './made-up/data/me.json';
import { PARTS } from './made-up/parts';
import { outOfAccount } from './steps';
import { onIphone, open, wordsOn } from './open';

// The account behind the photo on Home (the board, batches 20 and 22): one list of what is set, closed by its
// cross, with everything else a page in.
const server = stubServer();
beforeEach(() => localStorage.clear());

const account = async (path = '/dashboard/more') => {
  await open(path);
  await screen.findByRole('button', { name: 'Sign out' });
  return screen;
};
const row = (name: string | RegExp) =>
  screen.findByRole('link', { name }, { timeout: 4000 });
const ROLES = me['/v1/me/business-roles'].data;
const HOPE = {
  id: '01a2afd1-0000-7000-8000-000000000001',
  name: 'Hope Chapel',
  status: 'verified',
  role: 'owner',
  logoPath: null,
};

test('it opens on the places, what each is, and which one is open', async () => {
  server.answers['GET /v1/me/giving-roles'] = () =>
    json({ data: { organisations: [HOPE] } });
  await account();
  expect(await row('Adaeze Okon, @adaeze, open now')).toBeOnTheScreen();
  await row('Mama Put Lekki, Business');
  await row('Hope Chapel, Giving');
  const work = ROLES.works[0]!;
  await row(`${work.businessName}, ${work.locationName}, You get tips here`);
  await row('Add a business or organisation');
});
test('a business still being checked, or stopped, says so', async () => {
  const [one] = ROLES.manages;
  server.answers['GET /v1/me/business-roles'] = () =>
    json({
      data: {
        ...ROLES,
        manages: [
          { ...one, status: 'pending' },
          { ...one, businessId: 'b', name: 'Two', status: 'suspended' },
        ],
      },
    });
  await account();
  await row('Mama Put Lekki, Business, waiting for TipMe');
  await row('Two, Business, paused by TipMe');
});
test('the list says what is set: the bank, the plan, the way in', async () => {
  server.answers['GET /v1/me/payout-destination'] = () =>
    json({
      data: {
        destination: {
          bankName: 'Zenith Bank',
          last4: '4821',
          accountName: 'ADAEZE OKON',
          status: 'verified',
        },
        bankChangesFrom: null,
      },
    });
  server.answers['GET /v1/me/collect'] = () => refused('NOT_FOUND', 404);
  server.answers['GET /v1/me/recovery-email'] = () =>
    json({ data: { confirmed: true, hint: 'o•••@example.com' } });
  await account();
  await row('Bank account, Zenith Bank ••4821');
  await row(/^Plan, Pro/);
  await row(/^Sign-in and security, a•••@example.com$/);
  for (const name of ['Notifications', 'Your data', 'Referrals', 'Help'])
    await row(name);
  await row(/^What’s new/);
  // Each has its own place in the bar or on Home.
  for (const gone of ['Earnings', 'Settings', 'See my page'])
    expect(screen.queryByRole('link', { name: gone })).toBeNull();
});
describe('campaigns', () => {
  const running = async (...stopped: (string | null)[]) => {
    const list = (await (
      await answerFrom(PARTS, '/v1/me/campaigns')
    ).json()) as { data: { campaigns: object[] } };
    server.answers['GET /v1/me/campaigns'] = () =>
      json({
        data: {
          ...list.data,
          campaigns: stopped.map((stoppedAt, at) => ({
            ...list.data.campaigns[0],
            id: `campaign-${at}`,
            stoppedAt,
          })),
        },
      });
  };
  test('looked for here too: how many are running, and the one list they have', async () => {
    await running(null, '2026-12-01T09:00:00Z', null);
    await account();
    await fireEvent.press(await row('Campaigns, 2 running'));
    await waitFor(() => expect(screen).toHavePathname('/dashboard/campaigns'));
  });
  test('none made yet', async () => {
    await running();
    await account();
    await row('Campaigns, None yet');
  });
});
test('no second way in: the row asks for one', async () => {
  await account();
  await row('Sign-in and security, Add a recovery email, needs your attention');
});
test('the old address of Settings opens the same list', async () => {
  await account('/dashboard/settings');
  await row('Mama Put Lekki, Business');
});
test('the cross closes it, back to Home', async () => {
  await account();
  await outOfAccount();
  await waitFor(() => expect(screen).toHavePathname('/dashboard'));
});

describe('signing out', () => {
  // An iPhone's question is the phone's own, by the row; Android's is drawn in the middle.
  const asks = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions');
  beforeEach(() => asks.mockReset());
  const choose = async (button: 'Sign out' | 'Cancel') => {
    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    if (Platform.OS === 'ios')
      return act(async () =>
        asks.mock.calls.at(-1)![1](button === 'Cancel' ? 1 : 0),
      );
    const question = within(await screen.findByTestId('question'));
    question.getByText('You’ll need a code from your email to sign in again.');
    await fireEvent.press(question.getByRole('button', { name: button }));
    return undefined;
  };
  test('asks first, and says what it costs', async () => {
    await account();
    await choose('Cancel');
    expect(screen).toHavePathname('/dashboard/more');
    expect(screen.queryByTestId('question')).toBeNull();
  });
  onIphone('asks in the iPhone’s own way', async () => {
    await account();
    await choose('Cancel');
    expect(asks.mock.calls[0]![0]).toMatchObject({
      message: 'You’ll need a code from your email to sign in again.',
      options: ['Sign out', 'Cancel'],
      destructiveButtonIndex: 0,
      cancelButtonIndex: 1,
    });
  });
  test('unheard, it says so under the row, and can be asked again', async () => {
    server.answers['POST /v1/auth/sign-out'] = () => refused('INTERNAL_ERROR');
    await account();
    await choose('Sign out');
    await screen.findByText(/We couldn’t sign you out/);
    expect(screen).toHavePathname('/dashboard/more');
    server.answers = {};
    await choose('Sign out');
    await waitFor(() => expect(screen).toHavePathname('/start'));
  });
});

test('one thing to start: straight to it; two: a page with both', async () => {
  await account();
  await fireEvent.press(await row('Add a business or organisation'));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/settings/add'));
  await row(/^A business Codes for your places/);
  await row(/^An organisation A church, mosque or charity/);
});

describe('a login with no page', () => {
  const none = () => {
    server.answers['GET /v1/me/profile'] = () =>
      refused('PROFILE_NOT_FOUND', 404);
    server.answers['GET /v1/me/account'] = () =>
      json({
        data: {
          userId: 'u',
          email: 'ada@example.com',
          emailVerified: true,
          hasProfile: false,
          handle: null,
        },
      });
  };
  test('its places, the offer of a page, and only what belongs to the login', async () => {
    none();
    await open('/dashboard/settings');
    await row('Mama Put Lekki, Business');
    await row('Turn on your own page');
    await row(/^Sign-in and security/);
    await row('Notifications');
    expect(screen.queryByRole('link', { name: /^Bank account/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Plan/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Your data' })).toBeNull();
  });
  test('the offer opens choosing a username', async () => {
    none();
    await open('/dashboard/settings');
    await fireEvent.press(await row('Turn on your own page'));
    await screen.findByLabelText('Username');
    expect(wordsOn(screen)).toContain('Changing it later is part of Pro.');
  });
});
