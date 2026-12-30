import '~/native/boot';
import { Platform } from 'react-native';
import { fireEvent, waitFor, within } from '@testing-library/react-native';
import { answer, churchAs, forgetAnswers, MINE } from './giving-help';
import { open, wordsOn } from './open';

// The iPhone's own pages have their own tests.
const onAndroid = Platform.OS === 'ios' ? test.skip : test;

const at = (part: string) => `/dashboard/giving?part=${part}`;
const press = async (of: ReturnType<typeof within>, name: string | RegExp) =>
  fireEvent.press(await of.findByRole('button', { name }));
afterEach(forgetAnswers);

onAndroid(
  'People says who helps and as what, and who is still to answer',
  async () => {
    const screen = await open(at('people'));
    await screen.findByText('Adaeze Okon, you');
    screen.getByText('HQ admin, can withdraw');
    screen.getByText('Branch admin at Ajah');
    screen.getByText('funmi.bello@example.com');
    // The owner can't be removed, so there is nothing to open.
    expect(screen.queryByRole('button', { name: /Adaeze Okon/ })).toBeNull();
  },
);
onAndroid(
  'an invitation’s link is shown once, and a refusal keeps the form with its words',
  async () => {
    answer('POST', `${MINE}/invitations`, ({ body }) =>
      (body.target as { kind: string }).kind === 'link'
        ? { status: 201, data: { link: '/dashboard/giving#join=abc123' } }
        : {
            status: 400,
            error: { code: 'VALIDATION_FAILED', fields: ['target.email'] },
          },
    );
    const screen = await open(at('people'));
    await press(screen, 'Invite someone');
    const sheet = within(await screen.findByTestId('giving-people-sheet'));
    await press(sheet, 'Send invitation');
    await sheet.findByText('Enter an email, like name@example.com.');
    await fireEvent.press(sheet.getByText('Link'));
    await press(sheet, 'Make a link');
    await sheet.findByText(/#join=abc123/);
    sheet.getByText(/You won’t see it again/);
    sheet.getByRole('button', { name: 'Share' });
  },
);
onAndroid(
  'removing someone is asked first, and a refusal is said in the same sheet',
  async () => {
    const removed = answer('POST', `${MINE}/admins/[\\w-]+/remove`, () => ({
      status: 429,
      error: { code: 'RATE_LIMITED' },
    }));
    const screen = await open(at('people'));
    await press(screen, /Halima Yusuf/);
    const sheet = within(await screen.findByTestId('giving-people-sheet'));
    await press(sheet, 'Remove');
    expect(removed).not.toHaveBeenCalled();
    await press(sheet, 'Remove them');
    await sheet.findByText('You’ve done this a lot. Try again in an hour.');
    expect(removed).toHaveBeenCalledTimes(1);
  },
);
onAndroid(
  'Giving Free with six purposes showing offers room, not a form that would be refused',
  async () => {
    await churchAs({ plan: 'free' });
    answer('GET', `${MINE}/categories`, () => ({
      data: Array.from({ length: 6 }, (_, i) => ({
        id: `c${i}`,
        name: `Purpose ${i}`,
        slug: `purpose-${i}`,
        icon: 'heart',
        hidden: false,
        archived: false,
        position: i,
      })),
    }));
    const screen = await open(at('cats'));
    await press(screen, 'Add a purpose');
    const sheet = within(await screen.findByTestId('giving-purpose-sheet'));
    await sheet.findByText('Giving Free shows 6');
    expect(sheet.queryByLabelText('Name')).toBeNull();
  },
);
onAndroid(
  'a purpose with gifts leaves the page but stays in the records',
  async () => {
    answer('DELETE', `${MINE}/categories/[\\w-]+`, () => ({
      status: 409,
      error: { code: 'GIVING_CATEGORY_HAS_GIFTS' },
    }));
    const screen = await open(at('cats'));
    await press(screen, /^Welfare/);
    const sheet = within(await screen.findByTestId('giving-purpose-sheet'));
    await press(sheet, 'Remove it');
    await sheet.findByText(/Any gifts to it stay in your records/);
    await press(sheet, 'Remove it');
    await screen.findByText('Not used any more');
    screen.getByText('Any gifts to it are still in your records');
  },
);
onAndroid('a branch is closed only after a yes', async () => {
  const closed = answer('POST', `${MINE}/branches/[\\w-]+/close`, () => ({
    data: null,
  }));
  const screen = await open(at('branches'));
  await press(screen, /^Yaba/);
  const sheet = within(await screen.findByTestId('giving-branch-sheet'));
  await press(sheet, 'Close this branch');
  await sheet.findByText(/You can’t open it again/);
  expect(closed).not.toHaveBeenCalled();
  await press(sheet, 'Close it');
  await waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
});
test('a branch admin sees the organisation’s purposes and can’t change them', async () => {
  await churchAs({ role: 'branch_admin' });
  const screen = await open(at('cats'));
  await screen.findByText('At every branch');
  expect(wordsOn(screen)).toContain(
    'The owner and HQ admins look after these.',
  );
  expect(screen.queryByRole('button', { name: /^Tithe/ })).toBeNull();
});
onAndroid(
  'someone who may only look is not offered people or withdrawing, even by the address',
  async () => {
    await churchAs({ role: 'viewer' });
    const screen = await open(at('people'));
    // Back on the first page, which offers only what they may see.
    await screen.findByText('Given this month');
    expect(screen.queryByTestId('giving-people')).toBeNull();
    expect(screen.queryByRole('link', { name: /^People/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Withdraw/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Withdraw/ })).toBeNull();
  },
);
