import '~/native/boot';
import { SIGN_INKS } from '@/lib/redesign-sign';
import { placeSign, signSvg, staffBadge } from '~/business/sign';

jest.mock('expo-print', () => ({ printAsync: jest.fn(async () => undefined) }));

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
