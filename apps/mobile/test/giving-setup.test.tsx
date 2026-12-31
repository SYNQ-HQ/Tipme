import '~/native/boot';
import { printAsync } from 'expo-print';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { giving } from './made-up/parts/giving';
import { answer, churchAs, forgetAnswers, MINE, ORG } from './giving-help';
import { open, wordsOn } from './open';

jest.mock('expo-print', () => ({ printAsync: jest.fn(async () => undefined) }));
const printed = jest.mocked(printAsync);

const at = (part: string) => `/dashboard/giving?part=${part}`;
const press = async (of: ReturnType<typeof within>, name: string | RegExp) =>
  fireEvent.press(await of.findByRole('button', { name }));
afterEach(() => {
  forgetAnswers();
  printed.mockClear();
});
test('printing one code prints that page alone, with its name and code on it', async () => {
  const screen = await open(
    `/dashboard/giving/codes/print?org=${ORG}&code=${encodeURIComponent('/give/grace-chapel-lekki/tithes')}`,
  );
  await press(screen, 'Print 1 page');
  await waitFor(() => expect(printed).toHaveBeenCalledTimes(1));
  const { html, width, height } = printed.mock.calls[0]![0] as {
    html: string;
    width: number;
    height: number;
  };
  expect(html.match(/class="page"/g)).toHaveLength(1);
  expect(html).toContain('Tithes');
  // A5, at 72 dots to an inch.
  expect([width, height]).toEqual([420, 595]);
});

const PRO = {
  plan: 'free',
  priceMinor: '2500000',
  billingOn: true,
  period: null,
  next: null,
  lapsedAt: null,
  openPurchase: null,
};
test('Giving Pro is only described here: nothing sells it, or says where it is sold', async () => {
  await churchAs({ plan: 'free' });
  answer('GET', `${MINE}/pro`, () => ({ data: PRO }));
  const screen = await open(at('plan'));
  await screen.findByText('Giving Free');
  expect(wordsOn(screen)).not.toMatch(/₦25,000|website|card or bank/i);
  expect(screen.queryByRole('button', { name: /Get|Renew|Pay/ })).toBeNull();
});
test('details aren’t sent to TipMe while something is missing: each says so', async () => {
  await churchAs({ status: 'pending', verification: 'draft' });
  answer('GET', `${MINE}/verification`, () => ({
    data: {
      state: 'draft',
      registeredName: null,
      registrationNumber: null,
      contactPerson: 'Adaeze Okon',
      authorityNote: null,
      staffNote: null,
      submittedAt: null,
      documents: [],
      requiredDocuments: ['registration_certificate'],
      missing: ['registration_certificate'],
    },
  }));
  const sent = answer('POST', `${MINE}/verification/submit`, () => ({
    data: null,
  }));
  const screen = await open(at('check'));
  await press(screen, 'Send to TipMe');
  await screen.findByText('Enter the registered name.');
  screen.getByText('Add this one.');
  expect(sent).not.toHaveBeenCalled();
});
test('only the owner is asked for the organisation’s papers', async () => {
  await churchAs({
    status: 'pending',
    verification: 'draft',
    role: 'hq_admin',
  });
  const screen = await open(at('check'));
  await screen.findByText('The owner sends this');
  expect(screen.queryByText('Papers')).toBeNull();
});
test('a receipt asks before it shows an amount that is hidden here', async () => {
  const [, , gifts] = giving.routes!.find(
    ([method, path]) => method === 'GET' && path.test(`${MINE}/gifts`),
  )!;
  const { data } = (await gifts({
    query: new URLSearchParams('status=successful'),
  } as never)) as { data: { rows: { id: string }[] } };
  writeAmountsHidden(true);
  try {
    const screen = await open(
      `/dashboard/giving/gifts/${data.rows[0]!.id}/receipt?org=${ORG}`,
    );
    await screen.findByText('A receipt shows its amount');
    expect(wordsOn(screen)).not.toMatch(/₦\s?\d/);
    await press(screen, 'Show the receipt');
    await screen.findByText('Your receipt');
    expect(wordsOn(screen)).toMatch(/₦\s?\d/);
  } finally {
    await act(async () => writeAmountsHidden(false));
  }
});
