import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { apiFetch } from '@/lib/session-client';
import { json, refused, stubServer } from './growing-server';
import { open, wordsOn } from './open';

// The iPhone's own Campaigns are tested in campaigns.ios.test.tsx.
const onAndroid = Platform.OS === 'ios' ? test.skip : test;
const mockCopied = jest.fn(async (_: string) => true);
jest.mock('expo-clipboard', () => ({
  setStringAsync: (text: string) => mockCopied(text),
}));

const MIRROR = '/dashboard/campaigns/d30fe8fa-b546-41c2-b4e4-752d4d7717b9';
const BRIDAL = '/dashboard/campaigns/c70a2b91-d93a-40a0-9495-54a2bdf576d0';

const server = stubServer();

onAndroid(
  'Campaigns says what each place brought, and never a count that could name someone',
  async () => {
    const screen = await open('/dashboard/campaigns');
    await screen.findByText('Salon mirror');
    const said = wordsOn(screen);
    expect(said).toContain('3 of 20 places used');
    expect(said).toContain('₦24,000');
    expect(said).toContain('Fewer than 3');
    expect(said).not.toContain('October flyer');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Show 1 stopped campaign' }),
    );
    await screen.findByText('October flyer');
    await fireEvent.press(
      screen.getByRole('button', { name: 'Copy the link for Salon mirror' }),
    );
    await screen.findAllByText('Link copied');
    expect(mockCopied).toHaveBeenLastCalledWith(
      'https://www.usetipme.xyz/@adaeze/mirror',
    );
  },
);

onAndroid(
  'a new campaign is made once, however often the button is pressed',
  async () => {
    let answer = (_: Response) => {};
    server.answers = {
      'POST /v1/me/campaigns': () => new Promise((done) => (answer = done)),
    };
    const screen = await open('/dashboard/campaigns/new');
    await fireEvent.changeText(
      await screen.findByLabelText('Name it after the place'),
      'Shop counter',
    );
    expect(screen.getByLabelText('Link').props.value).toBe('shop-counter');
    const create = screen.getByRole('button', { name: 'Create campaign' });
    await act(async () => {
      fireEvent.press(create);
      fireEvent.press(create);
    });
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Creating…' }),
    );
    // Closing would leave it unsaid whether it was made.
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByLabelText('Link')).toBeTruthy();
    answer(refused('CAMPAIGN_SLUG_TAKEN', 409));
    await screen.findByText(
      'You already have a campaign with that link. Try another.',
    );
    expect(server.sent).toEqual([
      {
        url: '/v1/me/campaigns',
        body: { name: 'Shop counter', slug: 'shop-counter' },
      },
    ]);
  },
);

onAndroid(
  'with every place used, the sheet says why instead of asking for a name',
  async () => {
    const list = await apiFetch<{ limit: number }>('/v1/me/campaigns');
    server.answers = {
      'GET /v1/me/campaigns': () =>
        json({ data: { ...(list.ok ? list.data : {}), used: 20, limit: 20 } }),
    };
    const screen = await open('/dashboard/campaigns/new');
    await screen.findAllByText('All 20 places are used');
    expect(screen.queryByLabelText('Name it after the place')).toBeNull();
    expect(screen.queryByRole('link', { name: 'See Pro' })).toBeNull();
  },
);

onAndroid(
  'one campaign shows its results, and stopping it asks first',
  async () => {
    const screen = await open(MIRROR);
    await waitFor(() => expect(wordsOn(screen)).toContain('Salon mirror'));
    expect(wordsOn(screen)).toContain('142');
    expect(wordsOn(screen)).toContain('Tips each week');
    await fireEvent.press(
      screen.getByRole('button', { name: /Stop this campaign/ }),
    );
    await screen.findByText('Stop this campaign?');
    expect(server.sent).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Stop it' }));
    await screen.findByText(/Its link still opens your page, but new tips/);
    expect(server.sent).toHaveLength(1);
    expect(wordsOn(screen)).toContain(
      'You can’t start a stopped campaign again. Make a new one instead.',
    );
  },
);

onAndroid(
  'a rename that is refused keeps the sheet and the words typed',
  async () => {
    server.answers = {
      'PATCH /v1/me/campaigns/c70a2b91-d93a-40a0-9495-54a2bdf576d0': () =>
        refused('INTERNAL_ERROR'),
    };
    const screen = await open(BRIDAL);
    await waitFor(() => expect(wordsOn(screen)).toContain('Bridal fair'));
    await fireEvent.press(screen.getByRole('button', { name: /Rename/ }));
    await fireEvent.changeText(
      await screen.findByLabelText('New name'),
      'Expo',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Save name' }));
    await screen.findByText('We couldn’t rename it. Please try again.');
    expect(screen.getByLabelText('New name').props.value).toBe('Expo');
  },
);

onAndroid(
  'its own page keeps what was typed while another part shows, and saves it',
  async () => {
    const screen = await open(BRIDAL);
    await fireEvent.press(
      await screen.findByRole('radio', { name: 'Its page' }),
    );
    await fireEvent.changeText(
      screen.getByLabelText('Headline'),
      'Thank you, brides',
    );
    await fireEvent.press(screen.getByRole('radio', { name: 'Results' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Its page' }));
    expect(screen.getByLabelText('Headline').props.value).toBe(
      'Thank you, brides',
    );
    await fireEvent.press(
      screen.getByRole('button', { name: 'Change the cover' }),
    );
    await fireEvent.press(screen.getByRole('radio', { name: 'Same as page' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save page' }));
    await screen.findByRole('button', { name: 'Saved' });
    expect(server.sent[0]?.body).toMatchObject({
      on: true,
      headline: 'Thank you, brides',
      cover: null,
    });
  },
);

onAndroid('its QR code holds its own link', async () => {
  const screen = await open(MIRROR);
  await fireEvent.press(await screen.findByRole('radio', { name: 'QR code' }));
  await screen.findByLabelText(
    'QR code for www.usetipme.xyz/@adaeze/mirror, Purple style',
  );
  expect(wordsOn(screen)).toContain('Put it in one place only');
});

onAndroid('a campaign that isn’t there says so', async () => {
  const screen = await open(
    '/dashboard/campaigns/00000000-0000-4000-8000-000000000000',
  );
  await screen.findByText('We couldn’t find that campaign');
  expect(screen.getByRole('link', { name: 'See your campaigns' })).toBeTruthy();
});
