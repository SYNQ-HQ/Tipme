import '~/native/boot';
import { act, fireEvent, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { Platform } from 'react-native';
import { flip, open, wordsOn } from './open';

// The phone's web view (the robot check) has no native half here.

const answerMadeUp = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = answerMadeUp;
  writeAmountsHidden(false);
});
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
/** Everything asked for, with some answers changed: `METHOD /path` to what the server says instead. */
function watch(says: Record<string, () => Response | Promise<Response>> = {}) {
  const asked: string[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const to = `${init?.method ?? 'GET'} ${input.replace(/^https?:\/\/[^/]+/, '')}`;
    asked.push(to);
    return says[to]?.() ?? answerMadeUp(input, init);
  }) as typeof fetch;
  return asked;
}
const said = (words: string | RegExp) =>
  waitFor(() =>
    typeof words === 'string'
      ? expect(wordsOn(screen)).toContain(words)
      : expect(wordsOn(screen)).toMatch(words),
  );
const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);

// The iPhone's account is a sheet with its own pages: account-sheet, security, bank, data, notifications,
// pro and store, each `.ios.test.tsx`, check the same behaviour there.
const onAndroid = Platform.OS === 'android' ? test : test.skip;

onAndroid('the list says what is set now, and opens each part', async () => {
  await open('/dashboard/settings');
  for (const words of [
    'Adaeze Okon. Live',
    'Not written yet',
    'Pretend bank ••0000',
    'emails on, sound on',
    'Add a recovery email',
    /Pro\. Renews on \d+ \w+/,
    'Purple dashboard',
    'Download, or close your account',
  ])
    await said(words);
  await fireEvent.press(screen.getByText('Bank account'));
  await waitFor(() =>
    expect(screen).toHavePathname('/dashboard/settings/paid'),
  );
  await said('Usable');
});

// What people see of someone is in the iPhone's Page tab (page.ios.test.tsx).
onAndroid.each([
  ['page', 'People can open my page'],
  ['yours', 'What supporters see'],
  ['links', 'Links'],
  ['tip-amounts', 'Tip amounts'],
  ['handle', 'Change your username'],
])('/dashboard/settings/%s opens', async (part, words) => {
  await open(`/dashboard/settings/${part}`);
  await said(words);
});
const onIPhone = Platform.OS === 'ios';
test.each([
  ['paid', 'Change bank account'],
  ['notifications', 'Each tip'],
  ['security', 'Chrome on Windows'],
  ['plan', onIPhone ? 'Everything in Pro' : 'Side by side'],
  ['device', onIPhone ? 'follows your iPhone' : 'Dashboard colour'],
  ['data', onIPhone ? 'Close account' : 'Close your account'],
  // Ids other screens and emails use: a part, and the sheet they meant.
  ['recovery', 'A second way in, if you lose the first.'],
  ['get-paid', 'Change bank account'],
])('/dashboard/settings/%s opens', async (part, words) => {
  await open(`/dashboard/settings/${part}`);
  await said(words);
});

onAndroid('what a part saves shows in the list on the way back', async () => {
  await open('/dashboard/settings');
  await said('Not written yet');
  await fireEvent.press(screen.getByText('Your thank-you'));
  await type('Message', 'You made my week.');
  await press('Save thank-you');
  await said('Thank-you saved');
  await act(async () => router.back());
  await waitFor(() => expect(screen).toHavePathname('/dashboard/settings'));
  await said('You made my week.');
});

onAndroid(
  'a page turned off says so only once the server has saved it',
  async () => {
    await open('/dashboard/settings/page');
    const live = await screen.findByRole('switch', {
      name: /People can open my page/,
    });
    expect(live).toBeChecked();
    watch({
      'PUT /v1/me/page/state': () =>
        reply(500, { error: { code: 'INTERNAL_ERROR', message: 'x' } }),
    });
    await flip(live);
    await said(/couldn’t|didn’t/i);
    expect(
      screen.getByRole('switch', { name: /People can open my page/ }),
    ).toBeChecked();
    globalThis.fetch = answerMadeUp;
    await flip(screen.getByRole('switch', { name: /People can open my page/ }));
    await said('It’s off. Nobody can see it or tip you.');
  },
);

test('an email choice that isn’t saved goes back, with words', async () => {
  await open('/dashboard/settings/notifications');
  const tip = await screen.findByRole('switch', { name: 'Each tip' });
  watch({
    'PUT /v1/me/notification-preferences': () =>
      reply(500, { error: { code: 'INTERNAL_ERROR', message: 'x' } }),
  });
  await flip(tip);
  await said('We couldn’t save that. Please try again.');
  expect(screen.getByRole('switch', { name: 'Each tip' })).toBeChecked();
});

onAndroid(
  'a new sign-in email needs a code from each address, and a sheet that is busy stays open',
  async () => {
    await open('/dashboard/settings/security');
    await fireEvent.press(await screen.findByText('Email you sign in with'));
    await type('New email', 'okon@example.com');
    expect(wordsOn(screen)).toContain('For 72 hours after');
    let answer: (response: Response) => void = () => undefined;
    const asked = watch({
      'POST /v1/me/email/confirm': () =>
        new Promise<Response>((resolve) => (answer = resolve)),
    });
    expect(wordsOn(screen)).toContain('Can’t open your current email?');
    await press('Send a code to each');
    await type('Code from your new email', '111111');
    // One code of the two isn't enough.
    await press('Change email');
    await type('Code from your current email', '222222');
    await press('Change email');
    await press('Change email');
    const confirms = () =>
      asked.filter((one) => one === 'POST /v1/me/email/confirm').length;
    await waitFor(() => expect(confirms()).toBe(1));
    await press('Close');
    expect(screen.getByLabelText('Code from your new email')).toBeTruthy();
    await act(async () =>
      answer(reply(400, { error: { code: 'CODE_INVALID', message: 'x' } })),
    );
    // Refused: the old email stays, and the code can be typed again.
    await waitFor(() => expect(wordsOn(screen)).toMatch(/code/i));
    expect(wordsOn(screen)).toContain('adaeze@example.com');
    expect(wordsOn(screen)).not.toContain('Your email was changed');
  },
);

onAndroid(
  'a recovery email is added with a code from each address, then the list stops asking for one',
  async () => {
    await open('/dashboard/settings/recovery');
    await type('Recovery email', 'okon.home@example.com');
    await press('Send a code to each');
    await type('Code from your recovery email', '222222');
    await type('Code from your sign-in email', '333333');
    await press('Confirm recovery email');
    await said('Your recovery email is confirmed');
    await said('o••••@example.com');
  },
);

onAndroid(
  'for 72 hours after the sign-in email changed, the recovery email says when it can change',
  async () => {
    watch({
      'GET /v1/me/recovery-email': () =>
        reply(200, {
          data: {
            confirmed: false,
            hint: null,
            changesFrom: '2026-12-31T13:05:00.000Z',
          },
        }),
    });
    await open('/dashboard/settings/recovery');
    await said(/Your sign-in email changed recently.* from .*31 Dec/);
    expect(screen.queryByLabelText('Recovery email')).toBeNull();
    await press('OK');
  },
);

onAndroid(
  'a withdrawal PIN is set from here, with a code from the email',
  async () => {
    await open('/dashboard/settings/security');
    await fireEvent.press(await screen.findByText('Set a withdrawal PIN'));
    await press('Email me a code');
    await type('6-digit code', '123456');
    await press('Continue');
    await type('New PIN', '4829');
    await press('Continue');
    await type('Repeat your PIN', '4829');
    await press('Save PIN');
    await said('Change withdrawal PIN');
    await waitFor(() =>
      expect(screen.queryByLabelText('Repeat your PIN')).toBeNull(),
    );
  },
);

onAndroid(
  'signing out everywhere else asks first, and leaves this phone',
  async () => {
    await open('/dashboard/settings/security');
    await press('Sign out everywhere else');
    await said('This one stays signed in.');
    await press('Sign out the others');
    await waitFor(() =>
      expect(wordsOn(screen)).not.toContain('Chrome on Windows'),
    );
    expect(wordsOn(screen)).toContain('This device');
  },
);

onAndroid('an app is disconnected only after its question', async () => {
  await open('/dashboard/settings/connected-apps');
  const asked = watch();
  await press('Disconnect Stream Alerts');
  const sheet = await screen.findByTestId('app-sheet');
  await said('Tips it already sent you stay yours.');
  const revokes = () => asked.filter((one) => one.endsWith('/revoke')).length;
  expect(revokes()).toBe(0);
  await fireEvent.press(
    within(sheet).getByRole('button', { name: 'Disconnect' }),
  );
  await said('Stream Alerts can’t reach your account any more');
  expect(revokes()).toBe(1);
});

onAndroid(
  'the account can’t be closed with money in it, and the hidden amount stays hidden',
  async () => {
    writeAmountsHidden(true);
    await open('/dashboard/settings/data');
    await press('Close my account');
    await said('You can’t close an account with money in it.');
    expect(screen.queryByLabelText('Type CLOSE to confirm')).toBeNull();
    expect(wordsOn(screen)).not.toMatch(/₦\d/);
  },
);

const EMPTY = () =>
  reply(200, {
    data: {
      availableMinor: '0',
      confirmingMinor: '0',
      keptMinor: '0',
      onItsWayMinor: '0',
      refundHeldMinor: '0',
    },
  });
/** The close sheet, open on an empty balance, with the button that goes on. */
async function closing(says: Record<string, () => Response>) {
  const asked = watch({ 'GET /v1/me/dashboard': EMPTY, ...says });
  const watched = globalThis.fetch;
  const bodies: unknown[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    if (init?.method === 'DELETE') bodies.push(JSON.parse(String(init.body)));
    return watched(input, init);
  }) as typeof fetch;
  await open('/dashboard/settings/data');
  await press('Close my account');
  const sheet = await screen.findByTestId('close-sheet');
  return {
    bodies,
    times: (what: string) => asked.filter((one) => one === what).length,
    go: () =>
      fireEvent.press(
        within(sheet).getByRole('button', { name: 'Close my account' }),
      ),
  };
}
const CODE = 'POST /v1/me/account/close-code';
const END = 'DELETE /v1/me/account';
const SENT = () => reply(202, { data: { sent: true } });
const refuse = (status: number, code: string) => () =>
  reply(status, { error: { code, message: 'x' } });

onAndroid(
  'closing the account needs the word, then the emailed code, and says why it was refused',
  async () => {
    const { go, times, bodies } = await closing({
      [CODE]: SENT,
      [END]: refuse(409, 'BUSINESS_LAST_OWNER'),
    });
    await type('Type CLOSE to confirm', 'close it');
    await go();
    await said('Type CLOSE to confirm.');
    expect(times(CODE)).toBe(0);
    await type('Type CLOSE to confirm', 'CLOSE');
    await go();
    await said(
      'We’ve sent a code to your email. Enter it to close your account.',
    );
    expect(times(CODE)).toBe(1);
    await type('6-digit code', '12345');
    await go();
    await said('Enter the 6-digit code from your email.');
    expect(times(END)).toBe(0);
    await type('6-digit code', '123456');
    await go();
    await said('You’re the only owner of a business on TipMe.');
    expect(bodies).toEqual([{ confirm: 'DELETE', emailCode: '123456' }]);
    expect(screen).toHavePathname('/dashboard/settings/data');
  },
);
onAndroid(
  'an old closing code says so, and a new one can be asked for',
  async () => {
    const { go, times } = await closing({
      [CODE]: SENT,
      [END]: refuse(400, 'CODE_EXPIRED'),
    });
    await type('Type CLOSE to confirm', 'CLOSE');
    await go();
    await type('6-digit code', '000000');
    await go();
    await said('That code has expired. Send a new one.');
    await press('Send a new code');
    await said('We’ve sent a new code.');
    expect(times(CODE)).toBe(2);
    expect((await screen.findByLabelText('6-digit code')).props.value).toBe('');
  },
);
onAndroid(
  'an account with no email of its own closes on the word alone',
  async () => {
    const { go, bodies } = await closing({
      [CODE]: refuse(409, 'EMAIL_VERIFICATION_REQUIRED'),
      [END]: refuse(409, 'HAS_BALANCE'),
    });
    await type('Type CLOSE to confirm', 'CLOSE');
    await go();
    await said(/You can’t close your account while money is still confirming/);
    expect(bodies).toEqual([{ confirm: 'DELETE' }]);
  },
);
onAndroid(
  'with the balance unknown there is no way to close the account',
  async () => {
    watch({
      'GET /v1/me/dashboard': () =>
        reply(500, { error: { code: 'INTERNAL_ERROR', message: 'x' } }),
    });
    await open('/dashboard/settings/data');
    await press('Close my account');
    await said('We couldn’t check your balance. Please try again.');
    expect(screen.queryByLabelText('Type CLOSE to confirm')).toBeNull();
  },
);

onAndroid(
  'prices stay in sight while the person’s own money is hidden',
  async () => {
    writeAmountsHidden(true);
    await open('/dashboard/settings/plan');
    await press(/^Manage in/);
    await said('₦5,000');
  },
);

onAndroid(
  'a business is offered with no price for its plan, which the app doesn’t sell',
  async () => {
    await open('/dashboard/settings/plan');
    await said('One QR code for each place, and tips reach your staff.');
    await screen.findByRole('link', { name: 'Open my business' });
    expect(screen.queryByText(/Business Pro/)).toBeNull();
  },
);

onAndroid('Pro can be ended and got again, at the made-up store', async () => {
  await open('/dashboard/settings/plan');
  await press(/^Manage in/);
  await said('You’re on Free');
  await fireEvent.press(
    await screen.findByRole('link', { name: 'See what Pro gives' }),
  );
  await press('Get Pro');
  await said('You’re on Pro');
});

onAndroid(
  'the bank’s form opens from the saved bank, and can be left',
  async () => {
    await open('/dashboard/settings/paid');
    await press('Change bank account');
    await screen.findByLabelText('Account number');
    await press('Keep my current account');
    await said('Usable');
  },
);

describe('a page whose tips go to its own payment account', () => {
  const account = (status: string | null, requirementsDue: string[] = []) =>
    reply(200, {
      data: {
        enabled: true,
        environment: 'live',
        status,
        chargesEnabled: false,
        payoutsEnabled: false,
        feeCollector: null,
        requirementsDue,
        lastSyncedAt: null,
        collecting: false,
        paused: false,
        bank: null,
        tipsStartSoon: false,
      },
    });
  test('sees the three steps, and a refusal in words', async () => {
    watch({
      'GET /v1/me/payment-account': () => account(null),
      'POST /v1/me/payment-account/onboarding': () =>
        reply(409, {
          error: { code: 'PROVIDER_OUTCOME_UNKNOWN', message: 'x' },
        }),
    });
    await open('/dashboard/settings/payments');
    await screen.findByLabelText(/Step 1: Set up your payment account\. To do/);
    expect(
      screen.getByLabelText(/Step 3: Confirm who you are\. After step 1/),
    ).toBeTruthy();
    await press('Set up payments');
    await said('TipMe support will check it. Please don’t try again.');
  });
});
