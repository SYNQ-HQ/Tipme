import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { Share } from 'react-native';
import type { BusinessBalance, BusinessShareRow } from '@tipme/contracts';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { ownTab } from '~/native/go';
import { whereTo } from '~/native/links';
import { API, AT, changed, ID, manager, seenAs } from './business-help';
import { json, refused, stubServer } from './growing-server';
import me from './made-up/data/me.json';
import { onIphone, open, sharedLink, wordsOn } from './open';
import { button, link, press, words } from './seen';

// A business on the iPhone (the board, batch 24): four places of its own over the person's tabs, its money on
// purple, and the account behind its mark to go to another place.
const server = stubServer();
afterEach(() => writeAmountsHidden(false));

describe('its Home', () => {
  test('what can go, the week, who is on shift and what customers said', async () => {
    await open(AT);
    await words(/Mama Put Lekki\s+Ready to withdraw\s+₦38,650/);
    await words(/Given to your team, 45 tips/);
    await button('Withdraw');
    await button('Share link');
    await link(/^Zuri, Admiralty Way/);
    await words(/About \w+/);
    await words(
      /Shares on the way in\s+From tips that haven’t cleared yet\s+₦4,200/,
    );
  });
  test('its link is shared as the phone shares one', async () => {
    const shared = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    await open(AT);
    await press('Share link');
    expect(sharedLink(shared)).toBe('https://www.usetipme.xyz/b/mama-put');
    shared.mockRestore();
  });
  test('amounts hidden, none shows', async () => {
    writeAmountsHidden(true);
    await open(AT);
    await words(/45 tips/);
    expect(wordsOn(screen)).not.toMatch(/₦\s?\d/);
  });
  test('nothing in it yet: what gets it ready', async () => {
    await changed<BusinessBalance>(server, `${API}/balance`, (was) => ({
      ...was,
      balanceMinor: '0',
      onTheWayMinor: '0',
    }));
    server.answers[`GET ${API}/withdrawal-quote`] = () =>
      json({ data: { state: 'no_destination' } });
    server.answers[`GET ${API}/members`] = () => json({ data: [] });
    server.answers[`GET ${API}/invitations`] = () => json({ data: [] });
    await open(AT);
    await words(/Get ready/);
    await link('Add your bank');
    await link('Print your codes');
    // The big button, and its place in the list.
    expect(
      screen.getAllByRole('link', { name: 'Invite your team' }),
    ).toHaveLength(2);
  });
  test('TipMe is still checking it', async () => {
    await seenAs(server, (was) => ({ ...was, status: 'pending' }));
    await changed<unknown[]>(server, `${API}/members`, () => []);
    await changed<unknown[]>(server, `${API}/invitations`, () => []);
    await open(AT);
    await words(/TipMe is checking your details/);
    await words(/While you wait/);
    expect(screen.queryByText('Print your codes')).toBeNull();
    expect(wordsOn(screen)).not.toMatch(/This week/);
  });
  test('paused by TipMe: why, that the money waits, and who to ask', async () => {
    await seenAs(server, (was) => ({
      ...was,
      status: 'suspended',
      suspendedReason: 'We’re checking its papers.',
    }));
    await open(AT);
    await words(
      'We’re checking its papers. Your pages don’t take tips, and withdrawals and bank changes wait for now.',
    );
    await link('Contact TipMe');
  });
  test('Business Pro ended: what that means, and choosing who takes tips', async () => {
    await seenAs(server, (was) => ({
      ...was,
      plan: 'free',
      proLapsedAt: '2026-12-20T09:00:00.000Z',
      freeLimits: {
        applies: true,
        overLimit: true,
        staffLimit: 3,
        locationLimit: 1,
        locationId: was.locations[0]!.id,
        memberIds: [],
        pausedLocationIds: [was.locations[1]!.id],
        pausedMemberIds: [],
        canChange: true,
      } as never,
    }));
    await open(AT);
    await words(/Business Pro ended on 20 December 2026\./);
    await fireEvent.press(await link('Choose who takes tips'));
    await words(/Who takes tips on Free/);
    expect(wordsOn(screen)).not.toMatch(/website|Pay by/);
  });
  test('someone suggested a split: it is said here, and leads to it', async () => {
    await open(AT);
    await fireEvent.press(await link(/^Femi suggests keeping 90%/));
    await waitFor(() =>
      expect(screen).toHavePathname('/dashboard/business/team/share'),
    );
  });
  test('a manager sees their place and no money of the business’s', async () => {
    await seenAs(server, manager);
    await open(AT);
    await words(/This week/);
    await button('Share link');
    expect(screen.queryByText('Ready to withdraw')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull();
    expect(wordsOn(screen)).not.toContain('38,650');
  });
  test('its money didn’t load: a dash, never ₦0, and trying again', async () => {
    server.answers[`GET ${API}/balance`] = () => refused('INTERNAL_ERROR');
    await open(AT);
    await words(/—/);
    expect(wordsOn(screen)).not.toMatch(/₦0/);
    server.answers = {};
    await press('Try again');
    await words(/₦38,650/);
  });
  test('the business didn’t load', async () => {
    server.answers[`GET ${API}`] = () => refused('INTERNAL_ERROR');
    await open(AT);
    await words(/didn’t load/);
    server.answers = {};
    await press('Try again');
    await words(/₦38,650/);
  });
  test('which businesses they run didn’t load: trying again reads it afresh', async () => {
    server.answers['GET /v1/me/business-roles'] = () =>
      refused('INTERNAL_ERROR');
    await open(AT);
    await words(/didn’t load/);
    server.answers = {};
    await press('Try again');
    await words(/₦38,650/);
  });
  test('they run none: how to start one', async () => {
    server.answers['GET /v1/me/business-roles'] = () =>
      json({ data: { manages: [], works: [], invitations: 0 } });
    await open(AT);
    await words(/You don’t run a business on TipMe/);
    await link('Create your business');
  });
});

describe('getting about', () => {
  test.each([
    ['team', '/dashboard/business/team'],
    ['places', '/dashboard/business/codes'],
    ['share', '/dashboard/business/team/share'],
    ['plan', '/dashboard/business/details/plan'],
    ['business-bank', '/dashboard/business/details/bank'],
    ['week', '/dashboard/business/week'],
    // These two are not in the apps yet.
    ['reports', '/dashboard/business'],
    ['look', '/dashboard/business'],
  ])('a link to its #%s opens that page', async (part, path) => {
    await open(
      ownTab(
        whereTo(`https://www.usetipme.xyz${AT}?business=${ID}#${part}`).to,
      ),
    );
    await waitFor(() => expect(screen).toHavePathname(path), { timeout: 4000 });
  });
  test('its mark opens the account, which says where they are', async () => {
    await open(AT);
    await fireEvent.press(await link('Your account'));
    await link('Mama Put Lekki, Business, open now');
    await link('Adaeze Okon, @adaeze');
  });
  test('from the account to their own page, and the business is gone from over it', async () => {
    await open(AT);
    await fireEvent.press(await link('Your account'));
    await fireEvent.press(await link('Adaeze Okon, @adaeze'));
    await waitFor(() => expect(screen).toHavePathname('/dashboard'));
    expect(screen).toHaveSegments(['dashboard', '(tabs)', '(home)']);
  });
  test('from the account to a business: it takes the sheet’s place', async () => {
    await open('/dashboard/more');
    await fireEvent.press(await link('Mama Put Lekki, Business'));
    await waitFor(() => expect(screen).toHavePathname(AT));
    await words(/₦38,650/);
  });
  test('from one business to another, and its pages are the other’s', async () => {
    const [one] = me['/v1/me/business-roles'].data.manages;
    server.answers['GET /v1/me/business-roles'] = () =>
      json({
        data: {
          ...me['/v1/me/business-roles'].data,
          manages: [one, { ...one, businessId: 'two', name: 'Second Shop' }],
        },
      });
    await seenAs(server, (was) => was);
    const first = await server.answers[`GET ${API}`]!();
    const { data } = (await first.json()) as { data: object };
    server.answers['GET /v1/me/businesses/two'] = () =>
      json({ data: { ...data, id: 'two', name: 'Second Shop' } });
    await open(`${AT}?business=${ID}`);
    await words(/Mama Put Lekki/);
    await fireEvent.press(await link('Your account'));
    await fireEvent.press(await link('Second Shop, Business'));
    await waitFor(() => expect(screen).toHavePathname(AT));
    await words(/Second Shop/);
    expect(wordsOn(screen)).not.toContain('Mama Put Lekki');
    await fireEvent.press(await link('Your account'));
    await link('Second Shop, Business, open now');
  });
});

type Drawn = {
  type: string;
  props?: Record<string, unknown>;
  children?: unknown[];
};
const screens = (node: unknown): Drawn[] => {
  if (Array.isArray(node)) return node.flatMap(screens);
  const one = node as Drawn;
  if (!one || typeof one !== 'object') return [];
  return [
    ...(one.type === 'RNSScreen' ? [one] : []),
    ...(one.children ?? []).flatMap(screens),
  ];
};
onIphone(
  'the clock is dark again on its pages with no purple behind it',
  async () => {
    await open('/dashboard');
    await waitFor(() =>
      expect(screens(screen.toJSON())[0]?.props?.statusBarStyle).toBe('light'),
    );
    await act(async () => router.push(`${AT}/team` as never));
    await words(/Admiralty Way/);
    // The phone asks the outermost one while a sheet is open, and for a while after.
    await waitFor(() =>
      expect(
        screens(screen.toJSON())[0]?.props?.statusBarStyle,
      ).toBeUndefined(),
    );
  },
);

const week = async () => {
  await open(`${AT}/week`);
  await words(/Admiralty Way/);
};
describe('its week', () => {
  test('each place, each person, and what stood out', async () => {
    await week();
    await words(/Given/);
    await words(/This week/);
    await words(/₦34,800/);
    // Adaeze made 25,650 and hasn't shown the business.
    expect(wordsOn(screen)).not.toContain('25,650');
    await words(/Not shared/);
    await words(/People choose whether you see their amounts\./);
    await words(/Busiest/);
    await words(/Said most/);
    await words(/Amounts last updated .*once a day\./);
  });
  test('an earlier week, and back', async () => {
    await week();
    expect(screen.getByRole('button', { name: 'Later' })).toBeDisabled();
    await press('Earlier');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Later' })).toBeEnabled(),
    );
    await press('Later');
    await words(/This week/);
  });
  test('a week that didn’t load', async () => {
    const at = Object.keys(server.answers);
    expect(at).toEqual([]);
    await seenAs(server, (was) => was);
    const plain = globalThis.fetch;
    globalThis.fetch = ((url: string, init?: RequestInit) =>
      /insights/.test(url)
        ? Promise.resolve(refused('INTERNAL_ERROR'))
        : plain(url, init)) as typeof fetch;
    await open(`${AT}/week`);
    await words(/didn’t load/);
    globalThis.fetch = plain;
    await press('Try again');
    await words(/₦34,800/);
  });
});

describe('what customers said', () => {
  test('each note, who it is about, and reporting one', async () => {
    await open(`${AT}/customers`);
    await words(/About /);
    // The newest was written today.
    expect(wordsOn(screen)).toContain('Today');
    await words(/Touch and hold a note to report it\./);
    const [note] = await screen.findAllByTestId('customer-note');
    await fireEvent(note!, 'accessibilityAction', {
      nativeEvent: { actionName: 'report' },
    });
    await words(/Report note/);
    await press('Send report');
    await waitFor(() =>
      expect(server.sent.some(({ url }) => /report/.test(url))).toBe(true),
    );
    await words(/Reported\. TipMe is looking at it\./);
  });
  test('earlier weeks are there too, and one with none says so', async () => {
    await open(`${AT}/customers`);
    await words(/Best service we have had in Lekki\./);
    expect(await button('Later')).toBeDisabled();
    await press('Earlier');
    await words(/She sang for my mother’s birthday\./);
    expect(wordsOn(screen)).not.toMatch(/Best service/);
    await press('Earlier');
    await words('No notes that week');
    await press('Later');
    await words(/She sang for my mother’s birthday\./);
    await press('Later');
    await words(/This week/);
    await words(/Best service we have had in Lekki\./);
  });
  test('one from an earlier week, reported, says so when its sheet closes', async () => {
    await open(`${AT}/customers`);
    await press('Earlier');
    await words(/She sang for my mother’s birthday\./);
    const [note] = await screen.findAllByTestId('customer-note');
    await fireEvent(note!, 'accessibilityAction', {
      nativeEvent: { actionName: 'report' },
    });
    await words(/Report note/);
    await press('Send report');
    await words(/Reported\. TipMe is looking at it\./);
  });
});

test('the split somebody suggested is not said twice once it is answered', async () => {
  await changed<BusinessShareRow[]>(server, `${API}/shares`, (rows) =>
    rows.filter((row) => row.proposedBy !== 'member'),
  );
  await open(AT);
  await words(/₦38,650/);
  expect(wordsOn(screen)).not.toMatch(/suggests keeping/);
});
