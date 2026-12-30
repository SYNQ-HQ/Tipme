import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Share } from 'react-native';
import { onIphone, open, wordsOn } from './open';

/** Print on the iPhone (the board, batch 23). What the sheet says is in qr-print.test.tsx, for both phones. */

const mockPrint = jest.fn(async (_: unknown) => {});
jest.mock('expo-print', () => ({
  printAsync: (job: unknown) => mockPrint(job),
}));
beforeEach(() => {
  localStorage.clear();
  mockPrint.mockClear();
});
const words = () => wordsOn(screen).replace(/ +/g, ' ');
const button = (name: string) => screen.getByRole('button', { name });

test('the chosen shape is printed once, at its real size, for the campaign it was opened for', async () => {
  let done = () => {};
  mockPrint.mockImplementationOnce(
    () => new Promise<void>((resolve) => (done = resolve)),
  );
  await open('/dashboard/qr/print?size=a6&c=mirror');
  await screen.findByText('usetipme.xyz/@adaeze/mirror');
  expect(words()).toContain('A6, postcard size');
  expect(words()).toContain('Cut along the edge and stand it on the counter.');
  await fireEvent.press(screen.getByRole('radio', { name: 'Sticker' }));
  expect(words()).toContain('80 mm across');
  await fireEvent.press(button('Print'));
  await fireEvent.press(button('Print'));
  expect(mockPrint).toHaveBeenCalledTimes(1);
  const job = mockPrint.mock.calls[0]![0] as { html: string; width: number };
  expect(job.width).toBe(227);
  expect(job.html).toContain('@page{size:80mm 80mm;margin:0}');
  expect(job.html).toContain('www.usetipme.xyz/@adaeze/mirror');
  await act(async () => done());
});

test('closing the printer says nothing; a printer that fails is said', async () => {
  mockPrint.mockRejectedValueOnce({ code: 'ERR_PRINT_INCOMPLETE' });
  await open('/dashboard/qr/print');
  await waitFor(() => expect(button('Print')).toBeEnabled());
  await fireEvent.press(button('Print'));
  await waitFor(() => expect(button('Print')).toBeEnabled());
  expect(words()).not.toContain('We couldn’t open the printer');
  // For the page itself there is nothing to say about where it opens.
  expect(words()).not.toContain('Opens');
  mockPrint.mockRejectedValueOnce({ code: 'ERR_PRINTING_JOB_FAILED' });
  await fireEvent.press(button('Print'));
  await waitFor(() =>
    expect(words()).toContain(
      'We couldn’t open the printer. Please try again.',
    ),
  );
});

onIphone(
  'its design is changed on QR, and a print shop gets a file',
  async () => {
    const share = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    await open('/dashboard/qr/print?c=mirror');
    await waitFor(() => expect(button('Print')).toBeEnabled());
    await fireEvent.press(button('File for a print shop'));
    await waitFor(() => expect(share).toHaveBeenCalled());
    share.mockRestore();
    await fireEvent.press(screen.getByRole('link', { name: /^Design/ }));
    await waitFor(() => expect(screen).toHavePathname('/dashboard/qr'));
    expect(screen).toHaveSearchParams({ c: 'mirror' });
  },
);
