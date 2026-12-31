import '~/native/boot';
import { fireEvent, waitFor, within } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import type { BusinessWeek, WithdrawalRow } from '@tipme/contracts';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { currentWeek, stepWeek } from '@/lib/business/insights-api';
import { weekDays } from '@/lib/business/week-days';
import { API, AT, manager, seenAs } from './business-help';
import { json, refused, stubServer } from './growing-server';
import { startOver } from './made-up';
import { onIphone, open, wordsOn } from './open';
import { offPad, onPad } from './pad';
import { button, follow, link, press, words } from './seen';

// A business's money over time (the board, batches 24 and 29): what each day brought its team, and what it has
// withdrawn.
const server = stubServer();
beforeEach(() => {
  localStorage.clear();
  startOver();
});
afterEach(() => {
  offPad();
  writeAmountsHidden(false);
});

const LAST = stepWeek(currentWeek(), -1);
/** Monday to Sunday of a week. */
const dates = (week: string) =>
  weekDays({
    week,
    total: { totalMinor: '0' },
    countedTo: null,
    days: [{ from: '2000-01-01', date: '2000-01-01', totalMinor: '0' }],
    places: [],
  })!.map((day) => day.date);
const week = (
  of: string,
  each: (days: string[]) => [string, string, string][],
  upTo = 7,
): BusinessWeek => {
  const at = dates(of);
  const days = each(at).map(([from, date, totalMinor]) => ({
    from,
    date,
    totalMinor,
  }));
  return {
    week: of,
    total: {
      totalMinor: String(
        days.reduce((sum, day) => sum + Number(day.totalMinor), 0),
      ),
    },
    // Midnight in Lagos is 23:00 the evening before.
    countedTo: `${at[upTo - 1]}T23:00:00.000Z`,
    days,
    places: [],
  };
};
const says = (one: BusinessWeek) => {
  server.answers[`GET ${API}/week?week=${one.week}`] = () =>
    json({ data: one });
};

describe('each day', () => {
  const now = () =>
    says(week(currentWeek(), ([mon]) => [[mon!, mon!, '980000']], 1));
  test('stands under the week on Home, and says what it brought', async () => {
    now();
    await open(AT);
    await words(/₦9,800\s+Given to your team, 45 tips/);
    await press('Monday, ₦9,800');
    await words(/₦9,800\s+Given on Monday/);
    // Let go, it is the week again.
    await press('Monday, ₦9,800');
    await words(/Given to your team, 45 tips/);
  });
  test('of a week that is over, beside the week before it', async () => {
    says(
      week(LAST, ([mon, tue, wed, thu, , , sun]) => [
        [mon!, mon!, '100000'],
        [tue!, wed!, '300000'],
        [thu!, sun!, '600000'],
      ]),
    );
    says(
      week(stepWeek(LAST, -1), ([mon, , , , , , sun]) => [
        [mon!, sun!, '870000'],
      ]),
    );
    await open(`${AT}/week`);
    await press('Earlier');
    await words(/₦10,000/);
    await words(/₦1,300\s+more than the week before/);
    // Two days too quiet to say apart are one amount, whichever is pressed.
    await press('Tuesday, ₦3,000 for Tuesday and Wednesday');
    await words(/₦3,000\s+Given on Tuesday and Wednesday/);
    await press('Later');
    await words(/This week/);
    expect(wordsOn(screen)).not.toContain('Tuesday and Wednesday');
  });
  test('this week is beside the same days of the last', async () => {
    now();
    says(
      week(LAST, ([mon, tue, , , , , sun]) => [
        [mon!, mon!, '1080000'],
        [tue!, sun!, '9900000'],
      ]),
    );
    await open(`${AT}/week`);
    await words(/₦1,000\s+less than the same days last week/);
  });
  test('hidden, nothing gives an amount away: not the heights, not in words', async () => {
    writeAmountsHidden(true);
    now();
    await open(AT);
    await press('Monday, amount hidden');
    expect(wordsOn(screen)).not.toMatch(/₦\s?\d/);
    const tall = screen
      .getAllByTestId('bar', { includeHiddenElements: true })
      .map((bar) => [bar.props.style].flat(9).at(-1).height);
    expect(new Set(tall).size).toBe(1);
  });
  test('where the server keeps the amount to itself there are no days', async () => {
    says({
      ...week(currentWeek(), () => []),
      total: { hidden: true },
      countedTo: null,
    });
    await open(AT);
    await words(/45 tips/i);
    expect(screen.queryAllByTestId('bar')).toHaveLength(0);
  });
});

const out = (n: number, more: Partial<WithdrawalRow> = {}): WithdrawalRow => ({
  payoutId: `80d4c081-3bc7-402a-88ab-00000000000${n}`,
  requestedAt: `2026-12-1${n}T08:20:00.000000Z`,
  paidAt: `2026-12-1${n}T08:21:00.000000Z`,
  currency: 'NGN',
  amountMinor: `${n}000000`,
  state: 'sent',
  bank: { bankName: 'Zenith Bank', last4: '4821' },
  parts: null,
  ...more,
});
const PATH = `${API}/withdrawals`;
const lists = (query: string, items: WithdrawalRow[], next: string | null) => {
  server.answers[`GET ${PATH}${query}`] = () =>
    json({ data: { items, nextCursor: next } });
};

describe('Withdrawals', () => {
  test('from Home: each with when it was asked for and how it went', async () => {
    lists(
      '',
      [
        out(3, { state: 'processing', paidAt: null }),
        out(2, { state: 'failed', paidAt: null }),
      ],
      'more',
    );
    lists('?cursor=more', [out(1)], null);
    await open(AT);
    await fireEvent.press(await link('Withdrawals'));
    await waitFor(() => expect(screen).toHavePathname(`${AT}/withdrawals`));
    await words(/₦30,000\s+13 Dec, 09:20\s+On its way/);
    await words(/₦20,000\s+Back in your balance\s+Failed/);
    await press('Show more');
    await words(/₦10,000\s+11 Dec, 09:20\s+Sent/);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });
  test('the made-up business has two', async () => {
    await open(`${AT}/withdrawals`);
    await words(/₦60,000/);
    await words(/₦42,000/);
  });
  test('none yet, and a list that didn’t load', async () => {
    lists('', [], null);
    await open(`${AT}/withdrawals`);
    await words('Withdrawals show here');
    server.answers[`GET ${PATH}`] = () => refused('INTERNAL_ERROR');
    await open(`${AT}/withdrawals`);
    await words(/didn’t load/);
    lists('', [out(1)], null);
    await press('Try again');
    await words(/₦10,000/);
  });
  test('one opens: where it went, how much and how it stands', async () => {
    lists('', [out(1)], null);
    await open(`${AT}/withdrawals`);
    await press(/₦10,000/);
    await waitFor(() =>
      expect(screen).toHavePathname(`${AT}/withdrawals/${out(1).payoutId}`),
    );
    await words(/₦10,000\s+reached the bank/);
    await words(/To\s+Zenith Bank ••4821/);
    expect(screen.queryByRole('link', { name: 'Try again' })).toBeNull();
    expect(screen.queryByRole('link', { name: /Get help/ })).toBeNull();
  });
  test('one that failed can be tried again, or its bank looked at', async () => {
    lists('', [out(2, { state: 'failed', paidAt: null })], null);
    await open(`${AT}/withdrawals/${out(2).payoutId}`);
    await words(/₦20,000\s+didn’t reach the bank/);
    await words(/The money is back in the business’s balance\./);
    await link('Check bank details');
    await follow('Try again');
    await waitFor(() => expect(screen).toHavePathname(`${AT}/withdraw`));
  });
  test('one that is still being checked has a way to ask', async () => {
    lists('', [out(3, { state: 'in_review', paidAt: null })], null);
    await open(`${AT}/withdrawals/${out(3).payoutId}`);
    await words(/₦30,000\s+is being checked/);
    await link('Get help with this');
  });
  test('an older one is looked for further down the list', async () => {
    lists('', [out(3)], 'more');
    lists('?cursor=more', [out(1)], null);
    await open(`${AT}/withdrawals/${out(1).payoutId}`);
    await words(/₦10,000\s+reached the bank/);
  });
  test('one that isn’t there says so; one that didn’t load can be tried again', async () => {
    lists('', [out(3)], null);
    await open(`${AT}/withdrawals/${out(1).payoutId}`);
    await words('We can’t find this withdrawal');
    server.answers[`GET ${PATH}`] = () => refused('INTERNAL_ERROR');
    await open(`${AT}/withdrawals/${out(1).payoutId}`);
    lists('', [out(1)], null);
    await press('Try again');
    await words(/₦10,000\s+reached the bank/);
  });
  onIphone(
    'a manager who isn’t an owner has no way to it, and finds nothing there',
    async () => {
      onPad();
      await seenAs(server, manager);
      await open(AT);
      await button('Your account, Mama Put Lekki');
      const side = within(screen.getByTestId('sidebar'));
      await side.findByLabelText('Given');
      expect(side.queryByLabelText('Withdrawals')).toBeNull();
      expect(screen.queryByRole('link', { name: 'Withdrawals' })).toBeNull();
    },
  );
  onIphone('it is one of the places in an iPad’s sidebar', async () => {
    onPad();
    await open(AT);
    const side = within(await screen.findByTestId('sidebar'));
    await fireEvent.press(await side.findByLabelText('Withdrawals'));
    await waitFor(() => expect(screen).toHavePathname(`${AT}/withdrawals`));
  });
});
