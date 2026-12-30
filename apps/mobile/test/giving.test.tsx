import '~/native/boot';
import { Platform } from 'react-native';
import { fireEvent, waitFor, within } from '@testing-library/react-native';
import { open, wordsOn } from './open';

// The iPhone's own pages have their own tests.
const onAndroid = Platform.OS === 'ios' ? test.skip : test;

const HOME = '/dashboard/giving';

onAndroid(
  'Giving opens on what came in this month, the newest gift, and how each part stands',
  async () => {
    const screen = await open(HOME);
    await screen.findAllByText(/Grace Chapel Lekki/);
    await screen.findByText('Given this month');
    await screen.findByText('5 showing');
    await screen.findByText('4 people');
    const words = wordsOn(screen);
    expect(words).toContain('Emeka Nwosu, Lekki');
    expect(words).toMatch(/₦[\d,]+\s+ready/);
  },
);
onAndroid(
  'a gift opens over the page with who gave it and what reached them',
  async () => {
    const screen = await open(`${HOME}?part=gifts`);
    await fireEvent.press(
      await screen.findByText(/Bola Adewale, Lekki, 12:05/),
    );
    const sheet = within(await screen.findByTestId('gift-sheet'));
    await sheet.findByText('Thank you for the choir today.');
    sheet.getByText('₦4,875');
    sheet.getByRole('link', { name: 'Get the receipt' });
  },
);
onAndroid('a search by reference shows only the gifts it matches', async () => {
  const screen = await open(`${HOME}/transactions`);
  await screen.findByText(/Bola Adewale, Lekki, 12:05/);
  await fireEvent.changeText(
    screen.getByLabelText('Search by reference'),
    'NOTHING',
  );
  await screen.findByText('No gift matches');
  await fireEvent.press(screen.getByRole('button', { name: 'Clear' }));
  await waitFor(() => expect(wordsOn(screen)).toContain('Emeka Nwosu'));
});
