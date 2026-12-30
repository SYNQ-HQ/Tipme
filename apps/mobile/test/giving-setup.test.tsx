import '~/native/boot';
import { Platform } from 'react-native';
import { printAsync } from 'expo-print';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { giving } from './made-up/parts/giving';
import { answer, churchAs, forgetAnswers, MINE, ORG } from './giving-help';
import { flip, open, wordsOn } from './open';

// The iPhone's own pages have their own tests.
const onAndroid = Platform.OS === 'ios' ? test.skip : test;

jest.mock('expo-print', () => ({ printAsync: jest.fn(async () => undefined) }));
const printed = jest.mocked(printAsync);

const at = (part: string) => `/dashboard/giving?part=${part}`;
const press = async (of: ReturnType<typeof within>, name: string | RegExp) =>
  fireEvent.press(await of.findByRole('button', { name }));
afterEach(() => {
  forgetAnswers();
  printed.mockClear();
});

onAndroid(
  'Codes shows the whole organisation’s code, then one for each purpose',
  async () => {
    const screen = await open(at('codes'));
    await screen.findByText('For one purpose');
    screen.getByRole('image', { name: 'Code for Grace Chapel Lekki' });
    await press(screen, 'Tithes');
    const sheet = within(await screen.findByTestId('giving-code-sheet'));
    sheet.getByRole('image', { name: 'Code for Tithes' });
    sheet.getByText(/\/give\/grace[\w-]*\/tithes$/);
  },
);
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
onAndroid(
  'before TipMe verifies it there is no code to print, and the owner is sent to the check',
  async () => {
    await churchAs({ status: 'pending', verification: 'draft' });
    const screen = await open(at('codes'));
    await screen.findByText('Your codes come once TipMe verifies you');
    await screen.findByText('Send your details');
    expect(screen.queryByText(/Print/)).toBeNull();
  },
);

const PRO = {
  plan: 'free',
  priceMinor: '2500000',
  billingOn: true,
  period: null,
  next: null,
  lapsedAt: null,
  openPurchase: null,
};
onAndroid(
  'a payment that is waited for can’t be paid a second time',
  async () => {
    await churchAs({ plan: 'free' });
    answer('GET', `${MINE}/pro`, () => ({
      data: {
        ...PRO,
        openPurchase: { id: 'p1', status: 'PENDING', checkoutUrl: null },
      },
    }));
    const screen = await open(at('plan'));
    await screen.findByText('We’re waiting for your payment');
    expect(screen.queryByRole('button', { name: /Get Giving Pro/ })).toBeNull();
    await press(screen, 'Check again');
    await screen.findByText('Still waiting.');
  },
);
test('Giving Pro is only described here: nothing sells it, or says where it is sold', async () => {
  await churchAs({ plan: 'free' });
  answer('GET', `${MINE}/pro`, () => ({ data: PRO }));
  const screen = await open(at('plan'));
  await screen.findByText('Giving Free');
  expect(wordsOn(screen)).not.toMatch(/₦25,000|website|card or bank/i);
  expect(screen.queryByRole('button', { name: /Get|Renew|Pay/ })).toBeNull();
});
onAndroid(
  'a Giving Pro month that ends says what happens, and asks nobody to renew',
  async () => {
    const day = 86_400_000;
    const on = (days: number) =>
      new Date(Date.now() + days * day).toISOString();
    await churchAs({ plan: 'pro' });
    for (const [change, says] of [
      [
        {
          plan: 'pro',
          period: { startsAt: on(-31), endsAt: on(-1), graceEndsAt: on(2) },
        },
        'Everything keeps working until',
      ],
      [
        {
          plan: 'pro',
          period: { startsAt: on(-3), endsAt: on(27), graceEndsAt: on(30) },
        },
        'Paid until',
      ],
      [{ lapsedAt: on(-5) }, 'Giving Pro ended on'],
    ] as const) {
      answer('GET', `${MINE}/pro`, () => ({ data: { ...PRO, ...change } }));
      const screen = await open(at('plan'));
      await waitFor(() =>
        expect(wordsOn(screen)).toEqual(expect.stringContaining(says)),
      );
      expect(wordsOn(screen)).not.toMatch(/renew/i);
      await screen.unmount();
    }
  },
);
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
onAndroid('a switch the server refused goes back, and says why', async () => {
  answer('PATCH', MINE, () => ({
    status: 500,
    error: { code: 'INTERNAL_ERROR' },
  }));
  const screen = await open(at('ask'));
  const toggle = await screen.findByRole('switch', {
    name: /Ask people their name/,
  });
  const before = toggle.props.accessibilityState.checked as boolean;
  await flip(toggle);
  await screen.findByText(/We couldn’t save that\./);
  expect(
    screen.getByRole('switch', { name: /Ask people their name/ }).props
      .accessibilityState.checked,
  ).toBe(before);
});
onAndroid('on Giving Free another look can be seen and not saved', async () => {
  await churchAs({ plan: 'free' });
  const screen = await open(at('look'));
  await fireEvent.press(await screen.findByRole('radio', { name: /^Journal/ }));
  await screen.findByText('Journal comes with Giving Pro.');
  expect(screen.queryByRole('button', { name: 'Save look' })).toBeNull();
});
onAndroid(
  'Details, Reports and What changed open with their main facts',
  async () => {
    const details = await open(at('details'));
    await details.findByText('Verified by TipMe');
    details.getByText('The look of your page');
    await details.findByText('TipMe collects them, then you withdraw');
    await details.unmount();
    const reports = await open('/dashboard/giving/reports');
    await reports.findByText('Money and your bank');
    await reports.unmount();
    const log = await open('/dashboard/giving/audit');
    await log.findAllByText(/^(You|Adaeze Okon|TipMe), /);
  },
);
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
onAndroid(
  'adding an organisation says what is wrong beside its field',
  async () => {
    answer('POST', '/v1/me/giving/organisations', () => ({
      status: 409,
      error: { code: 'GIVING_SLUG_TAKEN' },
    }));
    const screen = await open('/dashboard/giving/register');
    await fireEvent.changeText(
      (await screen.findAllByLabelText('Name'))[0]!,
      'Grace Chapel',
    );
    expect(screen.getByLabelText('Address on TipMe').props.value).toBe(
      'grace-chapel',
    );
    await press(screen, 'Add it');
    await screen.findByText('Another organisation uses that. Try another.');
  },
);
