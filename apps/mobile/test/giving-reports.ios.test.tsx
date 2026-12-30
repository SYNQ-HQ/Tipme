import '~/native/boot';
import { fireEvent } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { answer, churchAs, forgetAnswers, MINE } from './giving-help';
import { open, wordsOn } from './open';
import { pullChoice } from './pull';
import { at, button, press, words } from './seen';

const mockDownload = jest.fn(async (..._asked: unknown[]) => ({ ok: true }));
jest.mock('@/lib/session-client', () => ({
  ...jest.requireActual<object>('@/lib/session-client'),
  apiDownload: (...asked: unknown[]) => mockDownload(...asked),
}));

// Reports, and what changed, of an organisation on the iPhone (the board, batch 25).
const AT = '/dashboard/giving';
const FAILS = { status: 500, error: { code: 'INTERNAL_ERROR' } };
beforeEach(() => mockDownload.mockReset().mockResolvedValue({ ok: true }));
afterEach(forgetAnswers);
/** Everything's: the first menu that has it. */
const file = (format: 'PDF' | 'Excel') => pullChoice(format);
const rows = () => screen.findAllByRole('button', { name: /^Download/ });

describe('Reports', () => {
  test('the month, as four files, each PDF or Excel', async () => {
    await open(`${AT}/reports`);
    await button('Download Everything');
    await button('Download By purpose');
    await button('Download By branch');
    await button('Download Money and your bank');
    await words(
      'Only gifts that were paid. Names show only if people shared them.',
    );
    await file('Excel')!.press();
    expect(String(mockDownload.mock.calls[0]![0])).toMatch(
      /reports\/summary.*xlsx/,
    );
  });
  test('other days: the last week, or dates of their own up to three years', async () => {
    await open(`${AT}/reports`);
    await rows();
    await pullChoice('Week')!.press();
    await file('PDF')!.press();
    const week = String(mockDownload.mock.calls[0]![0]);
    const day = (name: string, url: string) =>
      Date.parse(new URL(url, 'https://x').searchParams.get(name)!);
    expect(day('to', week) - day('from', week)).toBeLessThanOrEqual(
      6 * 86_400_000,
    );
    await pullChoice('Choose dates')!.press();
    const [from] = screen.container.queryAll(
      (one) => one.type === 'DatePicked' && one.props.testID === 'from',
    );
    await fireEvent(from!, 'valueChange', {}, new Date('2020-01-01T12:00:00'));
    await words('Choose up to three years at a time.');
    await file('PDF')?.press();
    expect(mockDownload).toHaveBeenCalledTimes(1);
  });
  test('one that failed is said', async () => {
    mockDownload.mockResolvedValue({ ok: false });
    await open(`${AT}/reports`);
    await rows();
    await file('PDF')!.press();
    await words(/couldn’t prepare|didn’t/);
  });
  test('a Viewer has none of the money, and is told about names', async () => {
    await churchAs({ role: 'viewer' });
    await open(`${AT}/reports`);
    await button('Download Everything');
    expect(wordsOn(screen)).not.toContain('Money and your bank');
    await words(/Your reports don’t show how to reach people\./);
  });
  test('a branch admin is told it is their branch only', async () => {
    await churchAs({ role: 'branch_admin' });
    await open(`${AT}/reports`);
    await words(/Only the branch you look after\./);
  });
  test('part of Giving Pro, which is only named', async () => {
    await churchAs({ plan: 'free' });
    await open(`${AT}/reports`);
    await words('Reports come with Giving Pro');
    await words(/You can still download your gifts from Gifts\./);
    expect(wordsOn(screen)).not.toMatch(/renew|website|buy|upgrade/i);
    expect(screen.queryByRole('button', { name: /^Download/ })).toBeNull();
  });
});

describe('What changed', () => {
  test('who did what, by day', async () => {
    await open(`${AT}/log`);
    await words(/Downloaded the gifts\s+Halima Yusuf, /);
    await words(/Changed the plan\s+You, /);
    await words(/Checked your organisation’s details\s+TipMe, /);
  });
  test('further back when asked, and a stop there is said', async () => {
    const one = (n: string) => ({
      id: n,
      action: 'plan.change',
      at: '2026-12-01T09:00:00.000Z',
      actor: `Person ${n}`,
      you: false,
      subjectId: null,
    });
    answer('GET', `${MINE}/audit`, ({ query }) =>
      query.get('cursor')
        ? FAILS
        : { data: { rows: [one('1')], next: 'more' } },
    );
    await open(`${AT}/log`);
    await words(/Person 1/);
    await press('Show more');
    await words('The rest didn’t load.');
    answer('GET', `${MINE}/audit`, () => ({
      data: { rows: [one('2')], next: null },
    }));
    await press('Try again');
    await words(/Person 2/);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });
  test('nothing yet', async () => {
    answer('GET', `${MINE}/audit`, () => ({ data: { rows: [], next: null } }));
    await open(`${AT}/log`);
    await words(
      /Nothing has changed yet\s+Each change shows here with who made it\./,
    );
  });
  test('it didn’t load', async () => {
    answer('GET', `${MINE}/audit`, () => FAILS);
    await open(`${AT}/log`);
    await button('Try again');
    await at(`${AT}/log`);
  });
});
