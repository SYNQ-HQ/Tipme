import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { Share } from 'react-native';
import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { ownTab } from '~/native/go';
import { whereTo } from '~/native/links';
import {
  answer,
  churchAs,
  forgetAnswers,
  MINE,
  MONEY,
  ORG,
} from './giving-help';
import { open, sharedLink, wordsOn } from './open';
import { at, button, follow, link, press, words } from './seen';
import { pickDate } from './typed-search';

// Giving on the iPhone (the board, batch 25): four places of its own and Search, what an organisation can
// withdraw on purple, and the account behind its mark.
const AT = '/dashboard/giving';
const FAILS = { status: 500, error: { code: 'INTERNAL_ERROR' } };
const noGifts = () =>
  answer('GET', `${MINE}/gifts`, () => ({ data: { rows: [], next: null } }));
afterEach(() => {
  forgetAnswers();
  writeAmountsHidden(false);
  location.hash = '';
});

describe('its Home', () => {
  test('what can go, the month, the newest gifts, and the rest of it', async () => {
    await open(AT);
    await words(/Grace Chapel Lekki\s+Ready to withdraw\s+₦[1-9][\d,]+/);
    await button('Withdraw');
    await button('Share page');
    await words(/Given, \d+ gifts/);
    await link(/^Emeka Nwosu, Tithes, Lekki/);
    await words(/Newest gifts\s+Ready to withdraw soon\s+₦[\d,]+/);
    await link('Money so far');
    await link('Reports');
    await link(/^People/);
    await link('What changed');
  });
  test('its giving page is shared as the phone shares one', async () => {
    const shared = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    await open(AT);
    await press('Share page');
    expect(sharedLink(shared)).toBe(
      'https://www.usetipme.xyz/give/grace-chapel-lekki',
    );
    shared.mockRestore();
  });
  test('amounts hidden, none shows, in words or for a screen reader', async () => {
    writeAmountsHidden(true);
    await open(AT);
    await words(/Given, \d+ gifts/);
    await link(/^Emeka Nwosu/);
    expect(wordsOn(screen)).not.toMatch(/₦\s?\d/);
    for (const one of screen.container.queryAll(
      ({ props }) => typeof props.accessibilityLabel === 'string',
    ))
      expect(one.props.accessibilityLabel).not.toMatch(/₦\s?\d/);
  });
  test('verified, and nobody has given yet: what gets it ready', async () => {
    noGifts();
    answer('GET', `${MONEY}/bank`, () => ({ data: null }));
    await open(AT);
    await words(/Get ready/);
    await link('Add your bank');
    await link('Choose what people give to');
    await link('Print your codes');
    expect(wordsOn(screen)).not.toMatch(/This month|Latest gifts/);
  });
  test('not sent to TipMe yet: that comes first, and only the owner can', async () => {
    await churchAs({ status: 'pending', verification: 'not_started' });
    await open(AT);
    await words(/Get ready/);
    await link(/^Send TipMe your details/);
    await link('Choose what people give to');
    // Its name isn't checked yet, so there is no bank to add and no page to share.
    expect(screen.queryByRole('link', { name: 'Add your bank' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Share page' })).toBeNull();
  });
  test('an HQ admin is told the owner sends them', async () => {
    await churchAs({
      status: 'pending',
      verification: 'draft',
      role: 'hq_admin',
    });
    await open(AT);
    await words(/Only the owner can send TipMe your details\./);
    expect(screen.queryByRole('link', { name: /^Send TipMe/ })).toBeNull();
  });
  test('an HQ admin the owner hasn’t let withdraw is told who can', async () => {
    await churchAs({ role: 'hq_admin' });
    answer('GET', `${MONEY}/quote`, () => ({
      status: 403,
      error: { code: 'FORBIDDEN' },
    }));
    await open(AT);
    await words(/Only the owner can withdraw\. They can let you do it too/);
    expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull();
  });
  test('TipMe is checking it', async () => {
    await churchAs({ status: 'pending', verification: 'submitted' });
    await open(AT);
    await words(/TipMe is checking your details/);
    await words(/While you wait/);
    await link('Choose what people give to');
    expect(wordsOn(screen)).not.toMatch(/This month/);
  });
  test('TipMe needs one more thing: what, and sending it again', async () => {
    await churchAs({ status: 'pending', verification: 'more_needed' });
    answer('GET', `${MINE}/verification`, () => ({
      data: {
        state: 'more_needed',
        staffNote: 'The number doesn’t match the name.',
        documents: [],
        requiredDocuments: [],
        missing: [],
      },
    }));
    await open(AT);
    await words(/TipMe needs one more thing/);
    await words(/The number doesn’t match the name\./);
    await link('Send it again');
  });
  test('paused by TipMe: said, with who to ask, and nothing to withdraw with', async () => {
    await churchAs({ status: 'suspended' });
    await open(AT);
    await words(/TipMe paused Grace Chapel Lekki/);
    await link('Contact TipMe');
    expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Share page' })).toBeNull();
  });
  test('a new bank waits: when withdrawals start, and no Withdraw', async () => {
    answer('GET', `${MONEY}/bank`, () => ({
      data: {
        bankName: 'Zenith Bank',
        last4: '4821',
        nameCheck: 'matched',
        heldUntil: new Date(Date.now() + 20 * 3_600_000).toISOString(),
        settingUp: false,
      },
    }));
    await open(AT);
    await words(/Withdrawals start/);
    expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull();
  });
  test('money that has left says so', async () => {
    answer('GET', MONEY, () => ({
      data: {
        scope: 'organisation',
        totals: {
          givenMinor: '10000000',
          giftFeesMinor: '250000',
          withdrawalFeesMinor: '5000',
          paidOutMinor: '0',
          pending: {
            heldMinor: '0',
            inAccountMinor: '4745000',
            inWithdrawalMinor: '5000000',
          },
        },
        differences: [],
      },
    }));
    await open(AT);
    await words(/₦50,000\s+is on its way/);
  });
  test('Finance sees the money, and no Withdraw', async () => {
    await churchAs({ role: 'finance' });
    await open(AT);
    await words(/Ready to withdraw\s+₦[1-9]/);
    await button('Share page');
    expect(screen.queryByRole('button', { name: 'Withdraw' })).toBeNull();
    expect(screen.queryByRole('link', { name: /^People/ })).toBeNull();
  });
  test('a Viewer sees gifts and none of its money', async () => {
    await churchAs({ role: 'viewer' });
    await open(AT);
    await words(/Given, \d+ gifts/);
    await link('What changed');
    expect(wordsOn(screen)).not.toMatch(
      /Ready to withdraw|Money so far|Newest gifts/,
    );
    // They set nothing up: those two places aren't theirs.
    expect(wordsOn(screen)).not.toMatch(/Scan to give/);
  });
  test('its money didn’t load: a dash, never ₦0, and trying again', async () => {
    answer('GET', MONEY, () => FAILS);
    await open(AT);
    await words(/—/);
    expect(wordsOn(screen)).not.toMatch(/₦0/);
    forgetAnswers();
    await press('Try again');
    await words(/Ready to withdraw\s+₦[1-9]/);
  });
  test('the organisation didn’t load', async () => {
    answer('GET', MINE, () => FAILS);
    await open(AT);
    await words(/didn’t load/);
    forgetAnswers();
    await press('Try again');
    await words(/Ready to withdraw\s+₦[1-9]/);
  });
  test('they run none: how to add one', async () => {
    answer('GET', '/v1/me/giving-roles', () => ({
      data: { organisations: [] },
    }));
    await open(AT);
    await words(/Take gifts for your organisation/);
    await link('Add your organisation');
    await link('Your account');
  });
  test('one that isn’t theirs is never another one’s page', async () => {
    await open(`${AT}?org=b1c0de00-0000-4000-8000-000000000009`);
    await words(/We can’t find this organisation/);
    expect(wordsOn(screen)).not.toContain('Grace Chapel');
  });
});

describe('an invitation’s link', () => {
  const CODE = 'ABCDEFGHJKMNPQRS';
  test('is answered on Home, and joining opens the organisation', async () => {
    const none = answer('GET', '/v1/me/giving-roles', () => ({
      data: { organisations: [] },
    }));
    const accepted = answer('POST', '/v1/me/giving/invitations/accept', () => ({
      data: { organisationId: ORG },
    }));
    location.hash = `#join=${CODE}`;
    await open(AT);
    await button('Accept');
    none.mockImplementation(() => ({
      data: {
        organisations: [
          {
            id: ORG,
            slug: 'grace-chapel-lekki',
            name: 'Grace Chapel Lekki',
            role: 'viewer',
            logoPath: null,
          },
        ],
      },
    }));
    await press('Accept');
    await waitFor(() => expect(accepted).toHaveBeenCalledTimes(1));
    await words(/Grace Chapel Lekki/);
    expect(location.hash).toBe('');
  });
  test('opened while Giving is already up, it is asked there', async () => {
    await open(AT);
    await words(/Grace Chapel Lekki/);
    expect(screen.queryByRole('button', { name: 'Accept' })).toBeNull();
    await act(async () => {
      location.hash = `#join=${CODE}`;
      window.dispatchEvent(new Event('hashchange'));
    });
    await button('Accept');
  });
});

describe('getting about', () => {
  test.each([
    ['given', '/given'],
    ['gifts', '/gifts'],
    ['overview', '/given'],
    ['money', '/money'],
    ['settlement', '/money'],
    ['bank', '/page/bank'],
    ['cats', '/page/purposes'],
    ['branches', '/page/branches'],
    ['codes', '/codes'],
    ['people', '/people'],
    ['reports', '/reports'],
    ['log', '/log'],
    ['plan', '/page/plan'],
    ['details', '/page'],
    ['verification', '/page/check'],
    ['settings', '/page/asked'],
    ['route', '/page/reach'],
  ])('a link to its #%s opens that page', async (part, path) => {
    await open(
      ownTab(whereTo(`https://www.usetipme.xyz${AT}?org=${ORG}#${part}`).to),
    );
    await at(`${AT}${path}`);
    // An address with no page keeps its name too.
    expect(
      (screen as unknown as { getSegments: () => string[] }).getSegments()[1],
    ).toBe('giving');
  });
  test.each([
    ['/transactions', '/gifts'],
    ['/settlement', '/money'],
    ['/audit', '/log'],
    ['/reports', '/reports'],
  ])('the older address %s still leads to its page', async (old, path) => {
    await open(ownTab(`${AT}${old}?org=${ORG}`));
    await at(`${AT}${path}`);
  });
  test('its mark opens the account, which says where they are', async () => {
    await open(AT);
    await follow('Your account');
    await link('Grace Chapel Lekki, Giving, open now');
    await follow('Adaeze Okon, @adaeze');
    await waitFor(() =>
      expect(screen).toHaveSegments(['dashboard', '(tabs)', '(home)']),
    );
  });
  test('from one organisation to another, and its pages are the other’s', async () => {
    const two = 'a1c0de00-0000-4000-8000-000000000002';
    const row = { slug: 'x', role: 'owner', logoPath: null };
    await churchAs({});
    answer('GET', `/v1/me/giving/organisations/${two}`, () => FAILS);
    answer('GET', '/v1/me/giving-roles', () => ({
      data: {
        organisations: [
          { ...row, id: ORG, name: 'Grace Chapel Lekki' },
          { ...row, id: two, name: 'Second Chapel' },
        ],
      },
    }));
    await open(AT);
    await words(/Grace Chapel Lekki/);
    await follow('Your account');
    await follow('Second Chapel, Giving');
    await at(AT);
    await words(/didn’t load/);
    expect(wordsOn(screen)).not.toContain('Grace Chapel Lekki');
  });
  test('a page that isn’t theirs to see says so by going Home', async () => {
    await churchAs({ role: 'viewer' });
    await open(`${AT}/people`);
    await at(AT);
    await words(/Given, \d+ gifts/);
  });
});

describe('what was given', () => {
  test('the month: how much, its weeks, what for, where and how', async () => {
    await open(`${AT}/given`);
    await words(/\d+ gifts,\s+₦[\d,]+\s+on average/);
    await words(/What for/);
    await words(/Tithes/);
    await words(/Where/);
    await words(/QR code/);
    await words(/Bank transfer/);
    expect(screen.getAllByTestId('bar').length).toBeLessThanOrEqual(6);
  });
  test('an earlier month, and back', async () => {
    await open(`${AT}/given`);
    await words(/on average/);
    expect(screen.getByRole('button', { name: 'Later' })).toBeDisabled();
    await press('Earlier');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Later' })).toBeEnabled(),
    );
    await press('Later');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Later' })).toBeDisabled(),
    );
  });
  test('dates of their own; more days than Free may ask for is said, not asked', async () => {
    await churchAs({ plan: 'free' });
    const asked: string[] = [];
    const plain = globalThis.fetch;
    globalThis.fetch = ((url: string, init?: RequestInit) => {
      if (/overview/.test(String(url))) asked.push(String(url));
      return plain(url, init);
    }) as typeof fetch;
    await open(`${AT}/given`);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Dates' }));
    const before = asked.length;
    await pickDate('from', new Date('2026-01-01T11:00:00Z'));
    await words(/Giving Free shows up to 92 days at a time/);
    await link('See your plan');
    expect(asked.length).toBe(before);
    globalThis.fetch = plain;
  });
  test('nothing in it: said once, with no bars', async () => {
    answer('GET', `${MINE}/overview`, () => ({
      data: {
        totalMinor: '0',
        count: 0,
        averageMinor: '0',
        trend: [],
        byCategory: [],
        byBranch: [],
        bySource: {
          qr: { count: 0, totalMinor: '0' },
          link: { count: 0, totalMinor: '0' },
        },
        byMethod: null,
        recent: [],
      },
    }));
    await open(`${AT}/given`);
    await words(/No gifts/);
    expect(screen.queryAllByTestId('bar')).toHaveLength(0);
    expect(wordsOn(screen)).not.toMatch(/What for/);
  });
});

test('Giving is left the way every place is: Home says whose it is', async () => {
  await open('/dashboard');
  await act(async () => router.push(AT as never));
  await words(/Grace Chapel Lekki/);
  await follow('Your account');
  await link('Adaeze Okon, @adaeze');
});
