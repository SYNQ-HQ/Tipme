import '~/native/boot';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { QR_FORMATS, QR_TENT_FORMAT } from '@/app/dashboard/qr/formats/formats';
import { measuresOf, sheetHtml, type SheetInput } from '~/qr/sheet';
import { open, wordsOn } from './open';

// The iPhone's own Print is tested in qr-print.ios.test.tsx.
const onAndroid = Platform.OS === 'ios' ? test.skip : test;
const mockPrint = jest.fn(async (_: unknown) => {});
jest.mock('expo-print', () => ({
  printAsync: (job: unknown) => mockPrint(job),
}));

const web = (file: string) =>
  readFileSync(path.resolve(__dirname, '../../web/src', file), 'utf8');
const sheet = (change: Partial<SheetInput>): SheetInput => ({
  shape: 'counter',
  code: { picture: 'data:image/png;base64,AA' },
  card: { card: '#ffffff', text: '#000000' },
  handle: 'adaeze',
  name: 'Adaeze',
  role: 'Barber',
  label: 'usetipme.xyz/@adaeze',
  lettered: true,
  ...change,
});

test('every sheet has the size on paper that the website prints', () => {
  const css = web('components/dashboard-redesign/dashboard-redesign-print.css');
  const printed = css.slice(css.indexOf('@media print'));
  const width = (shape?: string) =>
    Number(
      new RegExp(
        shape
          ? `\\[data-shape='${shape}'\\] \\{[^}]*?width: (\\d+)mm`
          : `page: qr-card;\\s*width: (\\d+)mm`,
      ).exec(printed)?.[1],
    );
  expect(measuresOf('a6').mm).toBe(width());
  for (const shape of [
    'tent',
    'receipt',
    'lock',
    'sticker',
    'business',
  ] as const)
    expect([shape, measuresOf(shape).mm]).toEqual([shape, width(shape)]);
});

test('a Pro sheet says the website’s words, in the website’s order', () => {
  const said = web('app/dashboard/qr/formats/formats.tsx');
  for (const { id } of [...QR_FORMATS, QR_TENT_FORMAT]) {
    const from = said.indexOf(`  ${id}: (`);
    const layout = said.slice(from, said.indexOf('\n  ),', from));
    // The business card is all names, and the sticker's words are its ring's.
    const theirs = [...layout.matchAll(/>\s*([A-Z][^<{]+?)\s*[<{]/g)].map(
      ([, words]) => words!,
    );
    expect(theirs.length > 0 || id === 'business' || id === 'sticker').toBe(
      true,
    );
    const mine = sheetHtml(sheet({ shape: id }), 1);
    let at = 0;
    for (const words of theirs) {
      at = mine.indexOf(words, at);
      expect([id, words, at > 0]).toEqual([id, words, true]);
    }
  }
});

test('the sticker’s ring says it twice, and a long name is cut to fit round it', () => {
  const ring = (name: string) =>
    sheetHtml(sheet({ shape: 'sticker', name }), 1);
  expect(ring('Adaeze')).toContain(
    '>Scan to tip Adaeze on TipMe. Scan to tip Adaeze on TipMe.<',
  );
  expect(ring('Oluwadamilola Akinwande')).toContain(
    'Scan to tip Oluwadamilo… on',
  );
});

test('a name is printed as words, never as a page’s own code', () => {
  const html = sheetHtml(
    sheet({ name: '<script>x</script>', role: 'A & "B"' }),
    1,
  );
  expect(html).not.toContain('<script>');
  expect(html).toContain('&lt;script&gt;');
});

onAndroid('Print prints the chosen shape once, at its real size', async () => {
  let done = () => {};
  mockPrint.mockImplementationOnce(
    () => new Promise<void>((resolve) => (done = resolve)),
  );
  const screen = await open('/dashboard/qr/print?size=a6&c=mirror');
  await screen.findByText('www.usetipme.xyz/@adaeze/mirror');
  expect(wordsOn(screen)).toContain('A6, postcard size');
  await fireEvent.press(screen.getByRole('radio', { name: 'Sticker' }));
  expect(wordsOn(screen)).toContain('80 mm across');
  const button = screen.getByRole('button', { name: 'Print' });
  await fireEvent.press(button);
  await fireEvent.press(button);
  expect(mockPrint).toHaveBeenCalledTimes(1);
  const job = mockPrint.mock.calls[0]![0] as {
    html: string;
    width: number;
    height: number;
  };
  expect([job.width, job.height]).toEqual([227, 227]);
  expect(job.html).toContain('@page{size:80mm 80mm;margin:0}');
  expect(job.html).toContain('www.usetipme.xyz/@adaeze/mirror');
  await act(async () => done());
});

onAndroid(
  'closing the printer says nothing; a printer that fails is said',
  async () => {
    mockPrint.mockRejectedValueOnce({ code: 'ERR_PRINT_INCOMPLETE' });
    const screen = await open('/dashboard/qr/print');
    await screen.findByText('www.usetipme.xyz/@adaeze');
    await fireEvent.press(screen.getByRole('button', { name: 'Print' }));
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Print' }).props.accessibilityState
          ?.busy,
      ).toBeFalsy(),
    );
    expect(wordsOn(screen)).not.toContain('We couldn’t open the printer');
    mockPrint.mockRejectedValueOnce({ code: 'ERR_PRINTING_JOB_FAILED' });
    await fireEvent.press(screen.getByRole('button', { name: 'Print' }));
    await screen.findAllByText(
      'We couldn’t open the printer. Please try again.',
    );
  },
);
