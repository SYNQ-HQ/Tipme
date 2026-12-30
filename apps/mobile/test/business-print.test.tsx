import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Platform } from 'react-native';
import * as Print from 'expo-print';
import { SIGN_INKS } from '@/lib/redesign-sign';
import { placeSign, signSvg, staffBadge } from '~/business/sign';
import { BUSINESS } from './made-up/parts/business';
import { open } from './open';

// The iPhone has its own pages for these, and their own tests (business*.ios.test.tsx).
const onAndroid = Platform.OS === 'ios' ? test.skip : test;

jest.mock('expo-print', () => ({ printAsync: jest.fn(async () => undefined) }));
const printed = jest.mocked(Print.printAsync);

onAndroid(
  'one page is printed for each place, then for each person, at the size it is cut to',
  async () => {
    await open(`/dashboard/business/codes/print?business=${BUSINESS.id}`);
    await screen.findByLabelText(/Sign for Mama Put Lekki, Yaba/);
    await fireEvent.press(
      screen.getByRole('button', { name: 'Print 2 pages' }),
    );
    await waitFor(() => expect(printed).toHaveBeenCalledTimes(1));
    const { html = '', width, height } = printed.mock.calls[0]![0];
    expect(html.match(/<section>/g)).toHaveLength(2);
    expect(html).toContain('@page{size:148mm 210mm;margin:0}');
    expect([width, height]).toEqual([420, 595]);
    await fireEvent.press(screen.getByText(/Staff badge/));
    await screen.findByRole('button', { name: 'Print 6 pages' });
  },
);

onAndroid('a badge’s link opens only that person’s badge', async () => {
  await open(
    `/dashboard/business/codes/print?business=${BUSINESS.id}&member=95be926c-b6ef-4b55-b3ad-e810c18915ff`,
  );
  await screen.findByRole('button', { name: 'Print 1 page' });
  screen.getByLabelText(/Badge for Adaeze/);
});

test('names of any length stay on the sign, and none of them can add to the page', () => {
  const ink = SIGN_INKS[0];
  const long = 'Mama Put & Daughters <b>"Lekki"</b> '.repeat(6);
  const signs = [
    placeSign({
      url: 'https://usetipme.xyz/b/a/b?src=qr',
      business: long,
      place: long,
      link: 'usetipme.xyz/b/a/b',
      logo: true,
      ink,
    }),
    staffBadge({
      url: 'https://usetipme.xyz/b/a/b/c?src=qr',
      name: long,
      business: long,
      host: 'usetipme.xyz',
      ink,
    }),
  ];
  for (const sign of signs) {
    for (const line of sign.words) {
      expect(line.y).toBeLessThanOrEqual(sign.height);
      expect(line.y).toBeGreaterThan(0);
    }
    expect(sign.code.side).toBeGreaterThan(sign.width * 0.35);
    expect(signSvg(sign, null)).not.toContain('<b>');
  }
});
