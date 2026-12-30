import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Platform } from 'react-native';
import { flip, open, wordsOn } from './open';

// The iPhone's own pages: work.ios.test.tsx.
const onAndroid = Platform.OS === 'ios' ? test.skip : test;
const answerMadeUp = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = answerMadeUp;
});
const refuse = (path: RegExp, status: number, code: string) => {
  globalThis.fetch = (async (input: string, init?: RequestInit) =>
    path.test(input) && init?.method && init.method !== 'GET'
      ? Response.json({ error: { code } }, { status })
      : answerMadeUp(input, init)) as typeof fetch;
};
const press = async (name: string | RegExp) =>
  fireEvent.press(screen.getByRole('button', { name }));

onAndroid(
  'Work says where they work, what is asked of them and what customers wrote',
  async () => {
    await open('/dashboard/work');
    await screen.findByText('Mama Put Lekki');
    await screen.findByLabelText(/Your badge at Mama Put Lekki: QR code/);
    const words = wordsOn(screen);
    expect(words).toContain('Ikoyi Grill House');
    expect(words).toContain(
      'Mama Put Lekki asks to keep 10% of your tips there',
    );
    expect(words).toContain('She kept our table when we ran late.');
  },
);

onAndroid(
  'with no photo of their own, their place says there is none yet',
  async () => {
    await open('/dashboard/work');
    await waitFor(() => expect(wordsOn(screen)).toContain(', no photo yet'));
    expect(wordsOn(screen)).not.toContain(', with your photo');
  },
);

onAndroid('a shift starts only once the server says so', async () => {
  await open('/dashboard/work');
  await screen.findByText('Mama Put Lekki');
  refuse(/shift\/start/, 409, 'TIPS_PAUSED_HERE');
  await press('Start my shift');
  await screen.findByText(/a shift can’t start/);
  expect(
    screen.queryByRole('button', { name: 'I’m done for today' }),
  ).toBeNull();
  globalThis.fetch = answerMadeUp;
  await press('Start my shift');
  await screen.findByRole('button', { name: 'I’m done for today' });
});

onAndroid(
  'showing the business a tip total is put back when it isn’t saved',
  async () => {
    await open('/dashboard/work');
    const total = () =>
      screen.getByRole('switch', { name: /Show them my tip total/ });
    await screen.findByRole('switch', { name: /Show them my tip total/ });
    refuse(/share-amounts/, 500, 'INTERNAL_ERROR');
    await flip(total());
    await screen.findByText('We couldn’t save that. Please try again.');
    expect(total()).not.toBeChecked();
    globalThis.fetch = answerMadeUp;
    await flip(total());
    await waitFor(() => expect(total()).toBeChecked());
  },
);

onAndroid('an accepted invitation becomes a second place', async () => {
  await open('/dashboard/work');
  await screen.findByTestId('work-invitation');
  await fireEvent.press(screen.getAllByRole('button', { name: 'Accept' })[0]!);
  await screen.findByText('Awolowo Road');
  expect(screen.queryByTestId('work-invitation')).toBeNull();
});

onAndroid(
  'a share is declined without a word about it, and never decided by itself',
  async () => {
    await open('/dashboard/work');
    await screen.findByTestId('work-share-ask');
    refuse(/shares\/.*\/decline/, 409, 'SHARE_NOT_OPEN');
    const decline = () =>
      screen.getAllByRole('button', { name: 'Decline' })[1]!;
    await fireEvent.press(decline());
    await screen.findByText('This proposal can’t be answered any more.');
    globalThis.fetch = answerMadeUp;
    await fireEvent.press(decline());
    await waitFor(() =>
      expect(screen.queryByTestId('work-share-ask')).toBeNull(),
    );
  },
);

onAndroid('leaving asks first, and a refusal keeps them there', async () => {
  await open('/dashboard/work');
  await fireEvent.press(await screen.findByText('Leave Admiralty Way'));
  await screen.findByText(/You stop showing there straight away/);
  const leave = () =>
    fireEvent.press(screen.getAllByRole('button', { name: 'Leave' }).at(-1)!);
  refuse(/leave/, 500, 'INTERNAL_ERROR');
  await leave();
  await screen.findByText('That didn’t go through. Please try again.');
  expect(screen.getByText('Leave Admiralty Way')).toBeOnTheScreen();
  globalThis.fetch = answerMadeUp;
  await leave();
  await waitFor(() =>
    expect(screen.queryByText('Leave Admiralty Way')).toBeNull(),
  );
});
