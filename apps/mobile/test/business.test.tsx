import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Platform } from 'react-native';
import type { BusinessDetail } from '@tipme/contracts';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { answerFrom } from './made-up/answer';
import { PARTS } from './made-up/parts';
import { BUSINESS } from './made-up/parts/business';
import { flip, open, wordsOn } from './open';

// The iPhone has its own pages for these, and their own tests (business*.ios.test.tsx).
const onAndroid = Platform.OS === 'ios' ? test.skip : test;

const ID = BUSINESS.id;
const AT = `/dashboard/business?business=${ID}`;
const answerMadeUp = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = answerMadeUp;
  writeAmountsHidden(false);
});

type Sent = { method: string; path: string; body: Record<string, unknown> };
/** Every change asked for; `answer` speaks for the server where it answers something. */
function watch(answer?: (sent: Sent) => Promise<Response> | Response | null) {
  const asked: Sent[] = [];
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const sent: Sent = {
      method,
      path: new URL(input).pathname,
      body:
        typeof init?.body === 'string'
          ? (JSON.parse(init.body) as Record<string, unknown>)
          : {},
    };
    if (method !== 'GET') asked.push(sent);
    return (await answer?.(sent)) ?? answerMadeUp(input, init);
  }) as typeof fetch;
  return asked;
}
const say = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
/** Her own business, as somebody else sees it. */
async function seenAs(change: (detail: BusinessDetail) => BusinessDetail) {
  const response = await answerFrom(PARTS, `/v1/me/businesses/${ID}`);
  const { data } = (await response.json()) as { data: BusinessDetail };
  return watch(({ method, path }) =>
    method === 'GET' && path === `/v1/me/businesses/${ID}`
      ? say(200, { data: change(data) })
      : null,
  );
}
const manager = (detail: BusinessDetail): BusinessDetail => ({
  ...detail,
  you: { role: 'location_manager', locationId: detail.locations[1]?.id },
  locations: detail.locations.slice(1),
});
const press = async (name: string | RegExp) =>
  fireEvent.press(screen.getByRole('button', { name }));
/** For a word the page behind the sheet has on a button too: the sheet's is last. */
const pressInSheet = async (name: string) =>
  fireEvent.press(screen.getAllByRole('button', { name }).at(-1)!);

onAndroid(
  'the business opens on its week and where each part stands',
  async () => {
    await open('/dashboard/business');
    await screen.findByText('Mama Put Lekki');
    await waitFor(() => expect(wordsOn(screen)).toMatch(/45\s+tips/));
    const words = wordsOn(screen);
    for (const part of ['Team', 'Places and codes', 'Share of tips', 'Money'])
      expect(words).toContain(part);
  },
);

test('the week names what each person made only where they share it', async () => {
  await open(`${AT}&part=week`);
  await screen.findAllByText(/Zuri/);
  await waitFor(() => expect(wordsOn(screen)).toContain('₦34,800'));
  const words = wordsOn(screen);
  // Adaeze made 25,650 and hasn't shown the business.
  expect(words).not.toContain('25,650');
  expect(words).toMatch(/Private|Not shared/);
});

onAndroid(
  'someone starts a shift for a person, and a refusal puts the switch back',
  async () => {
    await open(`${AT}&part=today`);
    const halima = () => screen.getByRole('switch', { name: 'Halima' });
    await screen.findByRole('switch', { name: 'Halima' });
    expect(halima()).not.toBeChecked();
    watch(({ path }) =>
      path.endsWith('/shift/start')
        ? say(409, { error: { code: 'TIPS_PAUSED_HERE' } })
        : null,
    );
    await flip(halima());
    await screen.findByText(/a shift can’t start/);
    expect(halima()).not.toBeChecked();
    globalThis.fetch = answerMadeUp;
    await flip(halima());
    await waitFor(() => expect(halima()).toBeChecked());
  },
);

onAndroid(
  'each place shows its code, and a new place joins the list',
  async () => {
    await open(`${AT}&part=places`);
    await screen.findByLabelText('QR code for Yaba');
    expect(wordsOn(screen)).toContain('usetipme.xyz/b/mama-put/yaba');
    await press('Add a place');
    await fireEvent.changeText(await screen.findByLabelText('Name'), 'Ikeja');
    expect(screen.getByLabelText('Address on TipMe')).toHaveProp(
      'value',
      'ikeja',
    );
    await press('Add it');
    await screen.findByText('Enter the address, up to 200 characters.');
    await fireEvent.changeText(
      screen.getByLabelText('Street address'),
      '4 Allen Avenue, Lagos',
    );
    await press('Add it');
    await screen.findByLabelText('QR code for Ikeja');
  },
);

test('a business TipMe paused says why, and that its money waits', async () => {
  await seenAs((detail) => ({
    ...detail,
    status: 'suspended',
    suspendedReason: 'We’re checking its papers.',
  }));
  await open(AT);
  await waitFor(() =>
    expect(wordsOn(screen)).toContain(
      'We’re checking its papers. Your pages don’t take tips, and withdrawals and bank changes wait for now.',
    ),
  );
});

test('the week’s naira says when it was last added up', async () => {
  await open(`${AT}&part=week`);
  await waitFor(() =>
    expect(wordsOn(screen)).toMatch(/Amounts last updated .*once a day\./),
  );
});

onAndroid('a manager gets no owner’s button, and never the money', async () => {
  await seenAs(manager);
  await open(`${AT}&part=places`);
  await screen.findByLabelText('QR code for Yaba');
  expect(screen.queryByRole('button', { name: 'Add a place' })).toBeNull();
  await fireEvent.press(screen.getAllByRole('button', { name: 'Edit' })[0]!);
  await screen.findByLabelText('Street address');
  expect(screen.queryByRole('button', { name: 'Close this place' })).toBeNull();
});
onAndroid(
  'a manager who follows a link to the money gets the business instead',
  async () => {
    await seenAs(manager);
    await open(`${AT}&part=money`);
    await screen.findByText('Mama Put Lekki');
    await screen.findByText('Team');
    expect(screen.queryByText('Ready to withdraw')).toBeNull();
    expect(screen.queryByText('Money')).toBeNull();
  },
);

onAndroid(
  'an invitation joins the list; an owner’s needs the code from the email first',
  async () => {
    await open(`${AT}&part=team`);
    await screen.findByText('Waiting to join');
    const asked = watch();
    await press('Invite someone');
    await fireEvent.changeText(
      await screen.findByLabelText('Their email'),
      'not an email',
    );
    await press('Send invitation');
    await screen.findByText('Enter an email address.');
    expect(asked).toHaveLength(0);
    await fireEvent.press(screen.getByRole('radio', { name: 'Owner' }));
    await fireEvent.changeText(
      screen.getByLabelText('Their email'),
      'ngozi@example.com',
    );
    await press('Email me a code');
    await screen.findByLabelText('6-digit code');
    await press('Invite as an owner');
    await screen.findByText('Enter the 6 digits from the email.');
    await fireEvent.changeText(screen.getByLabelText('6-digit code'), '123456');
    await press('Invite as an owner');
    await screen.findByText(/ngozi@example.com has 7 days to answer/);
    expect(asked.at(-1)?.body).toMatchObject({
      role: 'owner',
      emailCode: '123456',
    });
  },
);

onAndroid('removing someone asks first, and a refusal keeps them', async () => {
  await open(`${AT}&part=team`);
  await fireEvent.press(await screen.findByText('Halima'));
  await screen.findByLabelText(/Halima’s badge: QR code/);
  watch(({ path }) =>
    path.endsWith('/remove')
      ? say(500, { error: { code: 'INTERNAL_ERROR' } })
      : null,
  );
  await press('Remove from the team');
  await screen.findByText(
    'They stop showing straight away. Their tips stay theirs.',
  );
  await pressInSheet('Remove');
  await screen.findByText('That didn’t go through. Please try again.');
  globalThis.fetch = answerMadeUp;
  await pressInSheet('Remove');
  await waitFor(() =>
    expect(screen.queryByText('@halima, Admiralty Way')).toBeNull(),
  );
});

onAndroid(
  'a split someone suggested waits for the owner’s answer',
  async () => {
    await open(`${AT}&part=share`);
    await fireEvent.press(await screen.findByText('They suggest keeping 90%'));
    await screen.findByText('Femi suggests a split');
    const asked = watch();
    await press('Accept');
    await waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0]?.path).toMatch(/\/accept$/);
    await waitFor(() =>
      expect(screen.queryByText('They suggest keeping 90%')).toBeNull(),
    );
  },
);

test('the plan says what is paid for and what it covers', async () => {
  await open(`${AT}&part=plan`);
  await screen.findAllByText(/Business Pro/);
  await waitFor(() => expect(wordsOn(screen)).toMatch(/7\s+of 25/));
});

onAndroid(
  'when its month has ended, Business Pro says until when, and asks for no payment',
  async () => {
    const day = 86_400_000;
    const ended = (body: { data: object }) => ({
      data: {
        ...body.data,
        plan: 'pro',
        next: null,
        openPurchase: null,
        paymentUnderReview: false,
        current: {
          startsAt: new Date(Date.now() - 31 * day).toISOString(),
          endsAt: new Date(Date.now() - day).toISOString(),
          graceEndsAt: new Date(Date.now() + 2 * day).toISOString(),
        },
      },
    });
    const plain = globalThis.fetch;
    globalThis.fetch = (async (input: string, init?: RequestInit) => {
      const response = await plain(input, init);
      return /businesses\/[\w-]+\/pro$/.test(input)
        ? new Response(JSON.stringify(ended(await response.json())), {
            status: 200,
          })
        : response;
    }) as typeof fetch;
    try {
      for (const at of [AT, `${AT}&part=plan`]) {
        const shown = await open(at);
        await waitFor(() =>
          expect(wordsOn(shown)).toMatch(/You keep it until \d+ \w+/),
        );
        expect(wordsOn(shown)).not.toMatch(/Pay (by|now|for)|website/);
        expect(
          shown.queryByRole('button', { name: /Pay|Renew|Get/ }),
        ).toBeNull();
        await shown.unmount();
      }
    } finally {
      globalThis.fetch = plain;
    }
  },
);

onAndroid(
  'details are saved, and a locked name says who can change it',
  async () => {
    await open(`${AT}&part=details`);
    const name = await screen.findByLabelText('Business name');
    expect(name).toHaveProp('editable', false);
    await screen.findByRole('link', { name: /Ask TipMe to change/ });
    const asked = watch();
    await fireEvent.changeText(
      screen.getByLabelText('Phone, if you like'),
      '0801 234 5678',
    );
    await press('Save');
    await screen.findByText('Saved.');
    expect(asked[0]?.body).toEqual({
      contactName: 'Adaeze Okon',
      contactEmail: 'adaeze@example.com',
      contactPhone: '0801 234 5678',
    });
  },
);

onAndroid(
  'applying marks what is wrong and keeps what was typed; then it says TipMe is checking',
  async () => {
    await open('/dashboard/business/apply');
    await fireEvent.changeText(
      await screen.findByLabelText('Business name'),
      'Bukka & Co',
    );
    expect(screen.getByLabelText('Address on TipMe')).toHaveProp(
      'value',
      'bukka-and-co',
    );
    let made = false;
    watch(({ method, path }) =>
      method === 'POST' && path === '/v1/me/businesses'
        ? made
          ? say(201, { data: { ...BUSINESS, name: 'Bukka & Co' } })
          : say(400, {
              error: {
                code: 'VALIDATION_FAILED',
                fields: ['location.name', 'location.address'],
              },
            })
        : null,
    );
    await press('Send to TipMe');
    await screen.findByText('A few things are missing');
    expect(screen.getByLabelText('Business name')).toHaveProp(
      'value',
      'Bukka & Co',
    );
    made = true;
    await press('Send to TipMe');
    await screen.findByText('Thanks. We’re checking Bukka & Co.');
  },
);
