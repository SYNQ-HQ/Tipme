import '~/native/boot';
import { waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import type { GiftReceipt } from '@tipme/contracts';
import { receiptHtml } from '~/giving/receipt';
import { barButton, barMenu } from './bar-menu';
import { answer, churchAs, forgetAnswers, MINE, MONEY } from './giving-help';
import { onIphone, open, wordsOn } from './open';
import { at, button, follow, link, press, words } from './seen';
import { dates, pickDate, typeSearch } from './typed-search';

const mockDownload = jest.fn(async (..._asked: unknown[]) => ({ ok: true }));
jest.mock('@/lib/session-client', () => ({
  ...jest.requireActual<object>('@/lib/session-client'),
  apiDownload: (...asked: unknown[]) => mockDownload(...asked),
}));

// Gifts, one gift, Search and the money so far (the board, batch 25).
const AT = '/dashboard/giving';
const FAILS = { status: 500, error: { code: 'INTERNAL_ERROR' } };
const gift = (n: number) =>
  `a1c0de05-0000-4000-8000-${String(n).padStart(12, '0')}`;
beforeEach(() => mockDownload.mockClear());
afterEach(forgetAnswers);

describe('Gifts', () => {
  test('who gave, for what and where, under its day; one opens', async () => {
    await open(`${AT}/gifts`);
    await link(/^Emeka Nwosu, Tithes, Lekki/);
    await words(/Guest/);
    // Not paid is said in words.
    await words(/Being checked/);
    await follow(/^Bola Adewale, Offerings, Lekki/);
    await words(/Thank you for the choir today\./);
  });
  test('filtered from the bar, by what for, where and how it stands', async () => {
    await open(`${AT}/gifts`);
    await link(/^Emeka Nwosu/);
    await waitFor(() =>
      expect(barMenu('Filter')?.items.map((one) => one.title)).toEqual([
        'Everything',
        'Tithes',
        'Offerings',
        'Thanksgiving',
        'Building fund',
        'Welfare',
        'Every branch',
        'Lekki',
        'Ajah',
        'Yaba',
        'Paid',
        'Being checked',
        'Didn’t go through',
        'Refunded',
        'Dates',
      ]),
    );
    await barMenu('Filter')!.choose('Welfare');
    await link(/^Aisha Bello, Welfare/);
    expect(screen.queryByRole('link', { name: /^Emeka Nwosu/ })).toBeNull();
    await barMenu(/^Filter/)!.choose('Yaba');
    await words(/No gifts match/);
    await press('Show all gifts');
    await link(/^Emeka Nwosu/);
    // Only what was paid: none that waits, failed or went back.
    const unpaid = () =>
      screen.queryAllByRole('link', {
        name: /Being checked|Didn’t go through|Refunded/,
      });
    expect(unpaid().length).toBeGreaterThan(0);
    await barMenu('Filter')!.choose('Paid');
    await link(/^Emeka Nwosu/);
    await waitFor(() => expect(unpaid()).toHaveLength(0));
  });
  test('between two dates: this month first, and let go again', async () => {
    await open(`${AT}/gifts`);
    await link(/^Emeka Nwosu/);
    await waitFor(() => expect(barMenu('Filter')).not.toBeNull());
    expect(dates()).toHaveLength(0);
    await barMenu('Filter')!.choose('Dates');
    await waitFor(() => expect(dates()).toHaveLength(2));
    await pickDate('to', new Date('2020-01-01T11:00:00Z'));
    await words(/No gifts match/);
    await barMenu(/^Filter/)!.choose('Dates');
    await link(/^Emeka Nwosu/);
    expect(dates()).toHaveLength(0);
  });
  test('downloaded with the same filters', async () => {
    await open(`${AT}/gifts`);
    await link(/^Emeka Nwosu/);
    await waitFor(() => expect(barMenu('Filter')).not.toBeNull());
    await barMenu('Filter')!.choose('Refunded');
    await link(/^Sade Akin/);
    await barButton('Download')!.press();
    expect(String(mockDownload.mock.calls[0]![0])).toMatch(
      /gifts\.csv\?status=refunded$/,
    );
  });
  test('a Viewer can’t download, and has no branch of others hidden from them', async () => {
    await churchAs({ role: 'viewer' });
    await open(`${AT}/gifts`);
    await link(/^Emeka Nwosu, Tithes, Lekki/);
    expect(barButton('Download')).toBeNull();
  });
  test('none yet: sharing the page is what brings one', async () => {
    answer('GET', `${MINE}/gifts`, () => ({ data: { rows: [], next: null } }));
    await open(`${AT}/gifts`);
    await words(/No gifts yet\s+Gifts show here as they arrive\./);
    await button('Share page');
  });
  test('they didn’t load', async () => {
    answer('GET', `${MINE}/gifts`, () => FAILS);
    await open(`${AT}/gifts`);
    await words(/didn’t load/);
    forgetAnswers();
    await press('Try again');
    await link(/^Emeka Nwosu/);
  });
});

describe('one gift', () => {
  test('its note, who gave it, the fee and what reached them', async () => {
    await open(`${AT}/gifts/${gift(2)}`);
    await words(
      /Thank you for the choir today\.\s+Bola Adewale\s+gave\s+₦5,000/,
    );
    await words(/₦125/);
    await words(/To Grace Chapel Lekki\s+₦4,875/);
    await words(/Offerings/);
    await words(/TMG-/);
    await link('Receipt');
  });
  test('an email they shared, and what they said it was for', async () => {
    await open(`${AT}/gifts/${gift(8)}`);
    await words(/Food for the Christmas visit/);
    await open(`${AT}/gifts/${gift(1)}`);
    await words(/emeka\.nwosu@example\.com/);
  });
  test('waiting for the bank: nothing reached them yet, and no receipt', async () => {
    await open(`${AT}/gifts/${gift(5)}`);
    await words(/A bank transfer can take a few minutes/);
    expect(wordsOn(screen)).not.toMatch(/To Grace Chapel Lekki/);
    expect(screen.queryByRole('link', { name: 'Receipt' })).toBeNull();
  });
  test('it never went through', async () => {
    await open(`${AT}/gifts/${gift(13)}`);
    await words(/The payment didn’t go through/);
    expect(screen.queryByRole('link', { name: 'Receipt' })).toBeNull();
  });
  test('given back', async () => {
    await open(`${AT}/gifts/${gift(21)}`);
    await words(/Refunded/);
    await link('Receipt');
  });
  test('not theirs, or gone', async () => {
    await open(`${AT}/gifts/a1c0de05-0000-4000-8000-000000009999`);
    await words(/We couldn’t find that gift/);
    await button('See all gifts');
  });
  test('its receipt, printed from the bar', async () => {
    await open(`${AT}/gifts/${gift(2)}/receipt`);
    await words(/₦5,000/);
    await waitFor(() => expect(barButton('Print or save')).not.toBeNull());
  });
  test('the printed one carries the organisation’s logo, as the one on the screen does', () => {
    const receipt = {
      organisation: { name: 'Grace Chapel', logoPath: '/v1/x' },
      branch: null,
      category: 'Tithes',
      amountMinor: '500000',
      createdAt: '2026-12-26T00:48:13.315Z',
      reference: 'TMG-1',
      status: 'successful',
      paidVia: 'Paid through TipMe',
    } as unknown as GiftReceipt;
    expect(receiptHtml(receipt, 'data:image/webp;base64,AA==')).toContain(
      '<img src="data:image/webp;base64,AA==" alt="">',
    );
    expect(receiptHtml(receipt, null)).not.toContain('<img');
  });
});

describe('Search', () => {
  onIphone(
    'by the reference, and only it: names aren’t looked through',
    async () => {
      await open(`${AT}/find`);
      await words(/Search by reference/);
      await typeSearch('zzzz');
      await words(/No gift has “zzzz”/);
      await typeSearch('TMG');
      await words(/Emeka Nwosu/);
    },
  );
});

describe('the money so far', () => {
  test('how it adds up, each withdrawal, and the bank', async () => {
    await open(`${AT}/money`);
    await words(/Given\s+₦[\d,]+/);
    await words(/Gift fees\s+₦/);
    await words(/Reached your bank\s+₦250,000/);
    await words(/Still to come\s+₦/);
    await link(/^Bank account/);
    await follow(/^₦150,000/);
    await words(/TMW-WDX4T9/);
    await words(/Bank transfer fee\s+₦50/);
  });
  test('a difference in the records is said', async () => {
    const { data } = (await (
      await fetch(`https://api.test${MONEY}`)
    ).json()) as { data: object };
    answer('GET', MONEY, () => ({ data: { ...data, differences: [{}] } }));
    await open(`${AT}/money`);
    await words(/We’re checking a difference in our records/);
  });
  test('a branch admin sees their branch, and who withdraws', async () => {
    await churchAs({ role: 'branch_admin' });
    answer('GET', MONEY, () => ({
      data: {
        scope: 'branch',
        givenMinor: '1000000',
        giftFeesMinor: '25000',
      },
    }));
    await open(`${AT}/money`);
    await words(/Given\s+₦10,000/);
    await words(/Withdrawals are for the owner, HQ admins and Finance\./);
    expect(wordsOn(screen)).not.toMatch(/Bank account/);
  });
  test('before TipMe has checked it, there is none', async () => {
    await churchAs({ status: 'pending', verification: 'submitted' });
    await open(`${AT}/money`);
    await words(/No money yet/);
    await at(`${AT}/money`);
  });
});
