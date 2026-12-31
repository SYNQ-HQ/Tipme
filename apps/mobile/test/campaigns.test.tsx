import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { Share, type AlertButton } from 'react-native';
import { apiFetch } from '@/lib/session-client';
import { barButton, barMenu } from './bar-menu';
import { json, refused, stubServer } from './growing-server';
import { flip, open, sharedLink, wordsOn } from './open';
import { Ask } from '~/ui/ask';

/** Campaigns on the iPhone (the board, batch 23): the list, a new one, one campaign, its code and its own page. */

const mockCopied = jest.fn(async (_: string) => true);
const mockBrowser = jest.fn(async (_: string) => ({ type: 'opened' }));
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: (url: string) => mockBrowser(url),
}));
jest.mock('expo-clipboard', () => ({
  setStringAsync: (text: string) => mockCopied(text),
}));

const LIST = '/dashboard/campaigns';
const MIRROR_ID = 'd30fe8fa-b546-41c2-b4e4-752d4d7717b9';
const MIRROR = `${LIST}/${MIRROR_ID}`;
const BRIDAL = `${LIST}/c70a2b91-d93a-40a0-9495-54a2bdf576d0`;
const FLYER = `${LIST}/5b1f0c3e-2a44-4c52-9d6a-3f1c5f1f7a10`;
const server = stubServer();
let alerts: jest.SpyInstance;
let prompts: jest.SpyInstance;
beforeEach(() => {
  localStorage.clear();
  alerts = jest.spyOn(Ask, 'alert').mockImplementation(() => undefined);
  prompts = jest.spyOn(Ask, 'prompt').mockImplementation(() => undefined);
});
afterEach(() => {
  alerts.mockRestore();
  prompts.mockRestore();
});
const words = () => wordsOn(screen).replace(/ +/g, ' ');
const said = (what: string) =>
  waitFor(() => expect(words()).toContain(what), { timeout: 3000 });
const asked = (spy: jest.SpyInstance, title: string) =>
  waitFor(() => expect(spy.mock.lastCall?.[0]).toBe(title));
const answer = (spy: jest.SpyInstance, label: string, typed?: string) =>
  act(async () => {
    const buttons = spy.mock.lastCall?.[2] as {
      text?: string;
      onPress?: (typed?: string) => void;
    }[];
    const own = buttons.find((one) => one.text === label);
    if (!own) throw new Error(`No “${label}” in the question`);
    own.onPress?.(typed);
  });
/** The list with something about it changed. */
const listed = async (change: object) => {
  const list = await apiFetch<object>('/v1/me/campaigns');
  const data = { ...(list.ok ? list.data : {}), ...change };
  server.answers['GET /v1/me/campaigns'] = () => json({ data });
};

test('the list says what each place brought, and never a count that could name someone', async () => {
  await open(LIST);
  await said('Salon mirror');
  expect(words()).toContain('64 visits, 5 tips');
  expect(words()).toContain('₦24,000');
  expect(words()).toContain('23 visits, fewer than 3 tips');
  expect(words()).toContain('Your page link');
  // Stopped ones stand under their own heading, without a button to show them.
  expect(words()).toContain('Stopped 8 Nov');
  // The list counts the last 30 days: ₦0 there would read as all it ever brought.
  expect(words()).not.toMatch(/₦0(?!\d)/);
  await fireEvent.press(
    screen.getByRole('link', { name: /^Salon mirror 64 visits, 5 tips/ }),
  );
  await waitFor(() => expect(screen).toHavePathname(MIRROR));
});

test('with no campaigns there is one thing to do', async () => {
  await listed({ campaigns: [], used: 0 });
  await open(LIST);
  await said('See what brings your tips');
  expect(barButton('New campaign')).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'New campaign' }));
  expect(await screen.findByLabelText('Name')).toBeTruthy();
});

test('a new campaign is made once, however often the tick is pressed, and opens', async () => {
  let let_ = (_: Response) => {};
  server.answers['POST /v1/me/campaigns'] = () =>
    new Promise((done) => (let_ = done));
  await open(LIST);
  await said('Salon mirror');
  await barButton('New campaign')!.press();
  const name = await screen.findByLabelText('Name');
  const create = () => screen.getByRole('button', { name: 'Create' });
  expect(create()).toBeDisabled();
  await fireEvent.changeText(name, 'Shop counter');
  expect(screen.getByLabelText('End of the link').props.value).toBe(
    'shop-counter',
  );
  await act(async () => {
    fireEvent.press(create());
    fireEvent.press(create());
  });
  await act(async () => let_(refused('CAMPAIGN_SLUG_TAKEN', 409)));
  await said('You already have a campaign with that link. Try another.');
  expect(server.sent).toEqual([
    {
      url: '/v1/me/campaigns',
      body: { name: 'Shop counter', slug: 'shop-counter' },
    },
  ]);
  delete server.answers['POST /v1/me/campaigns'];
  await fireEvent.changeText(
    screen.getByLabelText('End of the link'),
    'counter',
  );
  await fireEvent.press(create());
  await waitFor(() =>
    expect(screen).toHavePathname(
      `${LIST}/0d0e5b1f-0000-4000-8000-000000000004`,
    ),
  );
  await said('Shop counter');
});

test('on Free with its one campaign running, New campaign says so and offers Pro', async () => {
  const me = await apiFetch<object>('/v1/me/profile');
  const profile = { ...(me.ok ? me.data : {}), plan: 'free' };
  server.answers['GET /v1/me/profile'] = () => json({ data: profile });
  const list = await apiFetch<{ campaigns: { name: string }[] }>(
    '/v1/me/campaigns',
  );
  await listed({
    used: 1,
    limit: 1,
    campaigns: list.ok
      ? list.data.campaigns.filter((one) => one.name === 'Salon mirror')
      : [],
  });
  await open(LIST);
  await said('Salon mirror');
  await barButton('New campaign')!.press();
  await asked(alerts, 'One campaign at a time on Free');
  expect(alerts.mock.lastCall?.[1]).toBe(
    'Pro runs 20. Or stop Salon mirror first.',
  );
  expect(screen.queryByLabelText('Name')).toBeNull();
  await answer(alerts, 'See Pro');
  await waitFor(() => expect(screen).toHavePathname('/dashboard/pro'));
});

test('on Pro with all 20 running, there is nothing to sell, only what to do', async () => {
  await listed({ used: 20, limit: 20 });
  await open(`${LIST}/new`);
  await asked(alerts, 'All 20 places are used');
  const buttons = alerts.mock.lastCall?.[2] as AlertButton[] | undefined;
  expect((buttons ?? []).map((one) => one.text)).not.toContain('See Pro');
});

test('one campaign: what it kept, each week by itself, visits and tips', async () => {
  await open(MIRROR);
  await said('₦49,000');
  expect(words()).toContain('Kept since 9 Nov');
  expect(words()).toContain('142');
  expect(words()).toContain('A week with 1 or 2 tips is left flat');
  const week = screen.getByRole('button', { name: 'Week of 16 Nov, 4 tips' });
  await fireEvent.press(week);
  expect(words()).toContain('₦16,000');
  expect(words()).toContain('Kept in the week of 16 Nov');
  // One or two tips: never how much.
  await fireEvent.press(
    screen.getByRole('button', { name: 'Week of 21 Dec, 1 or 2 tips' }),
  );
  expect(words()).toContain('1 or 2 tips');
  expect(words()).not.toContain('₦9,000');
  await fireEvent.press(
    screen.getByRole('button', { name: 'Week of 21 Dec, 1 or 2 tips' }),
  );
  expect(words()).toContain('Kept since 9 Nov');
});

test('too few tips to count: no amount is given away', async () => {
  await open(BRIDAL);
  await said('Fewer than 3 tips');
  expect(words()).toContain('Money shows from 3 tips');
  expect(words()).not.toMatch(/₦/);
  expect(screen.queryByRole('button', { name: /^Week of/ })).toBeNull();
});

test('a campaign’s link is shared, and copied from its menu', async () => {
  const share = jest
    .spyOn(Share, 'share')
    .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  await open(MIRROR);
  await said('₦49,000');
  await barButton('Share link')!.press();
  expect(sharedLink(share)).toBe('https://www.usetipme.xyz/@adaeze/mirror');
  await barMenu('More')!.choose('Copy link');
  expect(mockCopied).toHaveBeenLastCalledWith(
    'https://www.usetipme.xyz/@adaeze/mirror',
  );
  share.mockRestore();
});

test('a rename asks in one box; what was typed is kept when it is refused', async () => {
  const path = `PATCH /v1/me/campaigns/${MIRROR_ID}`;
  server.answers[path] = () => refused('INTERNAL_ERROR');
  await open(MIRROR);
  await said('₦49,000');
  await barMenu('More')!.choose('Rename');
  await asked(prompts, 'Rename campaign');
  expect(prompts.mock.lastCall?.[1]).toBe('The link stays the same.');
  expect(prompts.mock.lastCall?.[4]).toBe('Salon mirror');
  await answer(prompts, 'Save', '  ');
  expect(prompts.mock.lastCall?.[1]).toBe('Give the campaign a name.');
  expect(server.sent).toEqual([]);
  await answer(prompts, 'Save', 'Salon door');
  await waitFor(() =>
    expect(prompts.mock.lastCall?.[1]).toBe(
      'We couldn’t rename it. Please try again.',
    ),
  );
  expect(prompts.mock.lastCall?.[4]).toBe('Salon door');
  delete server.answers[path];
  await answer(prompts, 'Save', 'Salon door');
  await said('Salon door');
});

test('stopping asks first, and then there is nothing left to change', async () => {
  await open(MIRROR);
  await said('₦49,000');
  expect(barMenu('More')!.items.at(-1)).toMatchObject({
    title: 'Stop campaign',
  });
  await barMenu('More')!.choose('Stop campaign');
  await asked(alerts, 'Stop this campaign?');
  expect(server.sent).toEqual([]);
  await answer(alerts, 'Stop');
  await waitFor(() => expect(barMenu('More')).toBeNull());
  expect(server.sent).toHaveLength(1);
  expect(words()).toContain('₦49,000');
  expect(screen.queryByRole('link', { name: /^QR code/ })).toBeNull();
});

test('a stop that fails says so, and the campaign runs on', async () => {
  server.answers[`POST /v1/me/campaigns/${MIRROR_ID}/stop`] = () =>
    refused('INTERNAL_ERROR');
  await open(MIRROR);
  await said('₦49,000');
  await barMenu('More')!.choose('Stop campaign');
  await answer(alerts, 'Stop');
  await asked(alerts, 'We couldn’t stop it');
  expect(barMenu('More')).not.toBeNull();
});

test('a stopped campaign says from when to when', async () => {
  await open(FLYER);
  await said('Kept from 5 Oct to 8 Nov');
  expect(barButton('Share link')).toBeNull();
});

test('its QR code holds its own link, is shared, shown full screen and printed', async () => {
  await open(MIRROR);
  await said('₦49,000');
  await fireEvent.press(screen.getByRole('link', { name: /^QR code/ }));
  await waitFor(() => expect(screen).toHavePathname(`${MIRROR}/code`));
  await screen.findByLabelText(
    'QR code for www.usetipme.xyz/@adaeze/mirror, Purple style',
  );
  expect(barButton('Share your code')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Show full screen' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('link', { name: /^Print/ }));
  await waitFor(() => expect(screen).toHavePathname('/dashboard/qr/print'));
  await screen.findByText('usetipme.xyz/@adaeze/mirror');
});

test('its own page is kept by the tick, and the campaign says On', async () => {
  await open(MIRROR);
  await said('₦49,000');
  await fireEvent.press(
    screen.getByRole('link', { name: 'Its own page, Off' }),
  );
  await waitFor(() => expect(screen).toHavePathname(`${MIRROR}/own`));
  const own = await screen.findByRole('switch', { name: 'Use its own page' });
  expect(barButton('Save')?.off).toBe(true);
  expect(screen.queryByLabelText('Title')).toBeNull();
  await flip(own);
  await barButton('Save')!.press();
  // On without a title: said beside it, and nothing is sent.
  await waitFor(() => expect(words()).toMatch(/headline|title/i));
  expect(server.sent).toEqual([]);
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Thank you');
  await fireEvent.press(screen.getByRole('button', { name: /^Cover/ }));
  await fireEvent.press(await screen.findByRole('radio', { name: 'Danfo' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await said('Danfo');
  await barButton('Save')!.press();
  await waitFor(() => expect(screen).toHavePathname(MIRROR));
  expect(server.sent[0]).toMatchObject({
    url: `/v1/me/campaigns/${MIRROR_ID}/page`,
    body: { on: true, headline: 'Thank you', cover: { design: 'danfo' } },
  });
  expect(
    await screen.findByRole('link', { name: 'Its own page, On' }),
  ).toBeTruthy();
});

test('its own page is seen as it is made, and its link opens', async () => {
  await open(MIRROR);
  await said('₦49,000');
  await act(async () => router.push(`${MIRROR}/own` as never));
  const own = await screen.findByRole('switch', { name: 'Use its own page' });
  // On the usual page there is nothing to see here, but the link still opens.
  const opens = () => screen.getByRole('link', { name: 'Open the link' });
  expect(opens()).toBeTruthy();
  expect(screen.queryByTestId('own-preview')).toBeNull();
  await flip(own);
  const seen = () => screen.getByTestId('own-preview').props.accessibilityLabel;
  expect(seen()).toBe('Preview: Adaeze Okon');
  await fireEvent.changeText(screen.getByLabelText('Title'), 'Thank you');
  await fireEvent.changeText(
    screen.getByLabelText('Line under it'),
    'For sitting so still',
  );
  expect(seen()).toBe('Preview: Thank you. For sitting so still');
  await fireEvent.press(opens());
  await waitFor(() =>
    expect(mockBrowser).toHaveBeenCalledWith(
      expect.stringMatching(/^https:\/\/[^/]+\/@adaeze\/mirror$/),
    ),
  );
});

test('going back from its own page with something typed asks first', async () => {
  await open(BRIDAL);
  await said('Fewer than 3 tips');
  await act(async () => router.push(`${BRIDAL}/own` as never));
  await fireEvent.changeText(await screen.findByLabelText('Title'), 'Hello');
  await act(async () => router.back());
  await asked(alerts, 'Discard changes?');
  expect(screen).toHavePathname(`${BRIDAL}/own`);
});

test('on Free its own page leads to Pro', async () => {
  const one = await apiFetch<object>(`/v1/me/campaigns/${MIRROR_ID}`);
  const data = { ...(one.ok ? one.data : {}), pagesAvailable: false };
  server.answers[`GET /v1/me/campaigns/${MIRROR_ID}`] = () => json({ data });
  await open(MIRROR);
  await said('₦49,000');
  await fireEvent.press(
    screen.getByRole('link', { name: 'Its own page, Comes with Pro' }),
  );
  await waitFor(() => expect(screen).toHavePathname('/dashboard/pro'));
});

test('a campaign that isn’t there says so', async () => {
  await open(`${LIST}/00000000-0000-4000-8000-000000000000`);
  await screen.findByText('We couldn’t find that campaign');
  expect(
    within(screen.container).queryByRole('button', { name: /^Week of/ }),
  ).toBeNull();
});
