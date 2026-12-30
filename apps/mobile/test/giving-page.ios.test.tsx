import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Alert } from 'react-native';
import { barButton } from './bar-menu';
import { answer as serves, churchAs, forgetAnswers, MINE } from './giving-help';
import { giving } from './made-up/parts/giving';
import { flip, open, wordsOn } from './open';
import { pullChoice } from './pull';
import { at, button, follow, link, press, type, words } from './seen';
import { answer } from './steps';

// The Page tab of an organisation on the iPhone (the board, batch 25): what people see when they give, and
// what TipMe knows about it.
const AT = '/dashboard/giving';
const PAGE = `${AT}/page`;
const FAILS = { status: 500, error: { code: 'INTERNAL_ERROR' } };
const id = (kind: number, n: number) =>
  `a1c0de0${kind}-0000-4000-8000-${String(n).padStart(12, '0')}`;
let asked: jest.SpyInstance;
beforeEach(() => {
  asked = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});
afterEach(() => {
  asked.mockRestore();
  forgetAnswers();
  giving.reset?.();
});
const tick = (name = 'Save') => act(async () => barButton(name)!.press());
const SIX = (change: Record<string, unknown>[] = []) =>
  serves('GET', `${MINE}/categories`, () => ({
    data: Array.from({ length: 6 }, (_, i) => ({
      id: id(1, i + 1),
      name: `Purpose ${i}`,
      slug: `purpose-${i}`,
      icon: 'heart',
      hidden: false,
      archived: false,
      position: i,
      ...change[i],
    })),
  }));

describe('the tab', () => {
  test('who they are, then every part of the page and what TipMe knows', async () => {
    await open(PAGE);
    await words(/Grace Chapel Lekki\s+Checked by TipMe/);
    await button('Change your logo');
    await words(/What people give to\s+5\s+Branches\s+3/);
    for (const row of [
      /^What people give to/,
      /^Branches/,
      /^What people are asked/,
      /^Design/,
      /^About/,
      /^Bank account/,
      /^How gifts reach you/,
      /^Contact for TipMe/,
      /^Plan/,
    ])
      await link(row);
    expect(barButton('See your page')).not.toBeNull();
  });
  test('an HQ admin has all but the plan', async () => {
    await churchAs({ role: 'hq_admin' });
    await open(PAGE);
    await link(/^Contact for TipMe/);
    expect(screen.queryByRole('link', { name: /^Plan/ })).toBeNull();
  });
  test('a branch admin has only what people give to', async () => {
    await churchAs({ role: 'branch_admin' });
    await open(PAGE);
    await link(/^What people give to/);
    expect(screen.queryByRole('link', { name: /^Design/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^Bank account/ })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Change your logo' }),
    ).toBeNull();
  });
  test('not checked yet: that comes first, and there is no page to see or bank to add', async () => {
    await churchAs({ status: 'pending', verification: 'draft' });
    await open(PAGE);
    await link(/^Send your details to TipMe/);
    expect(barButton('See your page')).toBeNull();
    expect(screen.queryByRole('link', { name: /^Bank account/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /^How gifts/ })).toBeNull();
  });
});

describe('what people give to', () => {
  const PURPOSES = `${PAGE}/purposes`;
  test('in the order people see them, each with its own page', async () => {
    await open(PURPOSES);
    await words(/Tithes\s+Offerings\s+Thanksgiving\s+Building fund\s+Welfare/);
    await words(/People see them in this order\. Drag to change it\./);
    await follow(/^Offerings/);
    await at(`${PURPOSES}/${id(1, 2)}`);
  });
  test('moved without dragging, the ones it passes are sent in their new order', async () => {
    const sent: unknown[] = [];
    serves('PUT', `${MINE}/categories/order`, ({ body }) => {
      sent.push(body.ids);
      return { data: null };
    });
    await open(PURPOSES);
    const row = await link(/^Offerings/);
    await fireEvent(row, 'accessibilityAction', {
      nativeEvent: { actionName: 'up' },
    });
    await waitFor(() => expect(sent).toEqual([[id(1, 2), id(1, 1)]]));
  });
  test('a move that didn’t save says so', async () => {
    serves('PUT', `${MINE}/categories/order`, () => FAILS);
    await open(PURPOSES);
    await fireEvent(await link(/^Offerings/), 'accessibilityAction', {
      nativeEvent: { actionName: 'up' },
    });
    await words(/That didn’t go through/);
  });
  test('one is added with its link and picture', async () => {
    const sent = serves('POST', `${MINE}/categories`, ({ body }) => ({
      status: 201,
      data: {
        id: id(1, 9),
        position: 9,
        hidden: false,
        archived: false,
        ...body,
      },
    }));
    await open(PURPOSES);
    await words('Tithes');
    await tick('Add');
    await at(`${AT}/purpose`);
    await type('Name', 'School fees');
    expect(screen.getByLabelText('End of the link').props.value).toBe(
      'school-fees',
    );
    await words(/The link can’t change later\./);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Book' }));
    await pullChoice('Yaba', { on: 'top' })!.press();
    await tick('Add');
    await at(PURPOSES);
    expect((sent.mock.calls[0] as [{ body: object }])[0].body).toEqual({
      name: 'School fees',
      slug: 'school-fees',
      icon: 'book',
      branchId: id(2, 3),
    });
  });
  test('what is missing is said under it, and the sheet stays', async () => {
    serves('POST', `${MINE}/categories`, () => ({
      status: 400,
      error: { code: 'VALIDATION_FAILED', fields: ['name', 'slug'] },
    }));
    await open(`${AT}/purpose`);
    await words(/Shows at/);
    await tick('Add');
    await words(/Enter a name, up to 40 characters\./);
    await at(`${AT}/purpose`);
  });
  test('Giving Free with six showing makes room first, and there is nothing to fill in', async () => {
    await churchAs({ plan: 'free' });
    SIX();
    await open(`${AT}/purpose`);
    await words(/Giving Free shows 6/);
    expect(screen.queryByLabelText('Name')).toBeNull();
    expect(wordsOn(screen)).not.toMatch(/₦|website/);
  });
  test('its name, picture and whether it shows are kept with the tick', async () => {
    const sent = serves(
      'PATCH',
      `${MINE}/categories/${id(1, 1)}`,
      ({ body }) => ({
        data: {
          id: id(1, 1),
          slug: 'tithes',
          name: 'Tithes',
          icon: 'coins',
          position: 1,
          hidden: false,
          archived: false,
          ...body,
        },
      }),
    );
    await open(PURPOSES);
    await follow(/^Tithes/);
    await at(`${PURPOSES}/${id(1, 1)}`);
    await words(/…\/grace-chapel-lekki\/tithes/);
    await words(/The link stays, so printed codes keep working\./);
    expect(barButton('Save')!.off).toBe(true);
    await flip(
      await screen.findByRole('switch', { name: /Show it to people/ }),
    );
    await words(/Its link opens your main page/);
    await tick();
    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    expect((sent.mock.calls[0] as [{ body: object }])[0].body).toMatchObject({
      hidden: true,
    });
    await at(PURPOSES);
  });
  test('one with gifts leaves the page after a yes, and stays in the records', async () => {
    const deleted = serves('DELETE', `${MINE}/categories/[\\w-]+`, () => ({
      status: 409,
      error: { code: 'GIVING_CATEGORY_HAS_GIFTS' },
    }));
    await open(PURPOSES);
    await follow(/^Welfare/);
    await at(`${PURPOSES}/${id(1, 5)}`);
    await press('Remove');
    expect(asked.mock.calls[0]!.slice(0, 2)).toEqual([
      'Remove Welfare?',
      'You can’t bring it back. Its codes open your main page, and past gifts stay in your records.',
    ]);
    expect(deleted).not.toHaveBeenCalled();
    await answer(asked, 'Remove');
    await at(PURPOSES);
    await words(/Not used any more\s+Welfare/);
  });
  test('a branch admin changes their branch’s own, and only sees the rest', async () => {
    await churchAs({ role: 'branch_admin' });
    serves('GET', `${MINE}/branches`, () => ({
      data: [
        {
          id: id(2, 2),
          slug: 'ajah',
          name: 'Ajah',
          city: 'Lagos',
          closed: false,
        },
      ],
    }));
    SIX([{ name: 'Youth', branchId: id(2, 2) }]);
    await open(PURPOSES);
    await words(/Only at Ajah\s+Youth/);
    await words(/At every branch\s+Purpose 1/);
    await words(/The owner and HQ admins look after these\./);
    await link(/^Youth/);
    expect(screen.queryByRole('link', { name: /^Purpose 1/ })).toBeNull();
  });
  test('paused, it can be read and not changed', async () => {
    await churchAs({ status: 'suspended' });
    await open(PURPOSES);
    await words(/You can’t change this while TipMe has paused/);
    expect(barButton('Add')).toBeNull();
    expect(screen.queryByRole('link', { name: /^Tithes/ })).toBeNull();
  });
});

describe('branches', () => {
  const BRANCHES = `${PAGE}/branches`;
  test('whether people choose one, and each with its city', async () => {
    await open(BRANCHES);
    await words(/Lekki\s+Lagos\s+Ajah\s+Lagos\s+Yaba\s+Lagos/);
    await words(/Each has its own page and codes\./);
    const choose = await screen.findByRole('switch', {
      name: /People choose a branch/,
    });
    expect(choose.props.value).toBe(true);
    await flip(choose);
    await waitFor(() =>
      expect(
        screen.getByRole('switch', { name: /People choose a branch/ }).props
          .value,
      ).toBe(false),
    );
  });
  test('one is closed only after a yes', async () => {
    const closed = serves('POST', `${MINE}/branches/[\\w-]+/close`, () => ({
      data: null,
    }));
    await open(BRANCHES);
    await follow(/^Yaba/);
    await at(`${BRANCHES}/${id(2, 3)}`);
    await words(/…\/grace-chapel-lekki\/yaba/);
    await press('Close this branch');
    expect(asked.mock.calls[0]!.slice(0, 2)).toEqual([
      'Close Yaba?',
      'You can’t open it again. Its codes open your main page, and its gifts stay in your records.',
    ]);
    expect(closed).not.toHaveBeenCalled();
    await answer(asked, 'Close');
    await waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
    await at(BRANCHES);
  });
  test('a new one, with its link from its name', async () => {
    const sent = serves('POST', `${MINE}/branches`, ({ body }) => ({
      status: 201,
      data: { id: id(2, 9), closed: false, ...body },
    }));
    await open(BRANCHES);
    await words('Yaba');
    await tick('Add a branch');
    await at(`${AT}/branch`);
    await type('Name', 'Ikeja');
    await type('City', 'Lagos');
    await tick('Add');
    await at(BRANCHES);
    expect((sent.mock.calls[0] as [{ body: object }])[0].body).toEqual({
      name: 'Ikeja',
      slug: 'ikeja',
      city: 'Lagos',
    });
  });
  test('on Giving Free: what they are, with nothing sold', async () => {
    await churchAs({ plan: 'free' });
    await open(BRANCHES);
    await words(/Branches come with Giving Pro/);
    expect(barButton('Add a branch')).toBeNull();
    expect(wordsOn(screen)).not.toMatch(/₦|website|Get Giving Pro/);
  });
});

describe('what people are asked', () => {
  const ASKED = `${PAGE}/asked`;
  test('a switch the server refused goes back, and says why', async () => {
    serves('PATCH', MINE, () => FAILS);
    await open(ASKED);
    const theirName = { name: /Their name/ };
    const before = (await screen.findByRole('switch', theirName)).props.value;
    await flip(screen.getByRole('switch', theirName));
    await words(/We couldn’t save that\./);
    expect(screen.getByRole('switch', theirName).props.value).toBe(before);
  });
  test('the three amounts wait for the tick, and one that is too small says so', async () => {
    const sent = serves('PATCH', MINE, () => FAILS);
    await open(ASKED);
    await words(/Amounts to tap/);
    expect(barButton('Save')!.off).toBe(true);
    await type('First', '1');
    expect(barButton('Save')!.off).toBe(false);
    await tick();
    await words(/At least\s+₦[\d,]+/);
    expect(sent).not.toHaveBeenCalled();
  });
  test('on Free the weekly email isn’t theirs to turn on', async () => {
    await churchAs({ plan: 'free' });
    await open(ASKED);
    await words(/Weekly email\s+Comes with Giving Pro/);
    expect(screen.queryByRole('switch', { name: /Weekly email/ })).toBeNull();
  });
});

describe('design', () => {
  test('on Giving Free another look can be seen and not saved', async () => {
    await churchAs({ plan: 'free' });
    await open(`${AT}/look`);
    await fireEvent.press(
      await screen.findByRole('radio', { name: /^Journal/ }, { timeout: 4000 }),
    );
    await words(
      /Journal comes with Giving Pro\. You can look, but it won’t be saved\./,
    );
    expect(barButton('Save')!.off).toBe(true);
    expect(screen.queryByRole('radio', { name: 'Green' })).toBeNull();
  });
  test('on Giving Pro it is saved, and the sheet closes', async () => {
    const sent = serves('PATCH', `${MINE}/look`, ({ body }) => ({
      data: {
        ...giving_(),
        studioStyle: body.style,
        studioAccent: body.accent,
      },
    }));
    await open(PAGE);
    await follow(/^Design/);
    await at(`${AT}/look`);
    await fireEvent.press(
      await screen.findByRole('radio', { name: /^Linen/ }, { timeout: 4000 }),
    );
    await tick();
    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    await at(PAGE);
    await words(/Design\s+Linen/);
  });
});
/** The church as the server has it. */
function giving_() {
  const [, , read] = giving.routes!.find(
    ([method, path]) => method === 'GET' && path.test(MINE),
  )!;
  return (read({} as never) as { data: object }).data;
}

describe('its words, and whom TipMe writes to', () => {
  test('About is kept with the tick; what TipMe checked is asked for', async () => {
    const sent = serves('PATCH', MINE, ({ body }) => ({
      data: { ...giving_(), description: body.description },
    }));
    await open(`${PAGE}/about`);
    await words(/Name\s+Grace Chapel Lekki\s+Kind\s+Church/);
    await link('Ask to change these');
    await words(/TipMe checked these\./);
    await type('About', 'Come as you are.');
    await tick();
    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    expect((sent.mock.calls[0] as [{ body: object }])[0].body).toMatchObject({
      description: 'Come as you are.',
    });
    await at(PAGE);
  });
  test('until TipMe has checked it the owner can still change its name, link and kind', async () => {
    await churchAs({ status: 'pending', verification: 'draft' });
    await open(`${PAGE}/about`);
    expect((await screen.findByLabelText('Name')).props.value).toBe(
      'Grace Chapel Lekki',
    );
    expect(screen.getByLabelText('Link').props.value).toBe(
      'grace-chapel-lekki',
    );
    expect(pullChoice('Church')!.on).toBe(true);
    expect(
      screen.queryByRole('link', { name: 'Ask to change these' }),
    ).toBeNull();
  });
  test('the contact, with what is wrong under it', async () => {
    serves('PATCH', MINE, () => ({
      status: 400,
      error: { code: 'VALIDATION_FAILED', fields: ['contactEmail'] },
    }));
    await open(`${PAGE}/contact`);
    await words(/People who give don’t see this\./);
    await type('Email', 'nobody');
    await tick();
    await words(/email/i);
    await at(`${PAGE}/contact`);
    expect(wordsOn(screen)).not.toMatch(/People who give don’t see this/);
  });
});

describe('how gifts reach them', () => {
  const REACH = `${PAGE}/reach`;
  const own = (state: string) =>
    serves('GET', `${MINE}/route`, () => ({
      data: {
        route: 'direct',
        takingGifts: false,
        notTakingReason: null,
        directAccount: { state },
        canSetUp: true,
      },
    }));
  test('TipMe collects them: said, with who to ask', async () => {
    await open(REACH);
    await words(/Gifts go into your TipMe balance first\./);
    await link('Ask to change this');
  });
  test('an account of their own that needs more: the next step is the owner’s', async () => {
    own('needs_action');
    await open(REACH);
    await words(/Our payment partner needs more from you/);
    await button('Add it');
    await button('Check again');
  });
  test('someone else is told whose it is', async () => {
    await churchAs({ role: 'hq_admin' });
    own('setting_up');
    await open(REACH);
    await words(/The owner sets this up\./);
    expect(screen.queryByRole('button', { name: 'Carry on' })).toBeNull();
  });
});

describe('the plan', () => {
  const PLAN = `${PAGE}/plan`;
  const day = 86_400_000;
  const on = (days: number) => new Date(Date.now() + days * day).toISOString();
  const FREE = {
    plan: 'free',
    priceMinor: '2500000',
    billingOn: true,
    period: null,
    next: null,
    lapsedAt: null,
    openPurchase: null,
  };
  const has = (change: object) =>
    serves('GET', `${MINE}/pro`, () => ({ data: { ...FREE, ...change } }));
  test('what it is, until when, and how much of it is used', async () => {
    has({
      plan: 'pro',
      period: { startsAt: on(-3), endsAt: on(27), graceEndsAt: on(30) },
    });
    await open(PLAN);
    await words(/Giving Pro\s+Until \d+ \w+ \d{4}/);
    await words(/What people give to\s+5, no limit/);
    await words(/People\s+3 of 25/);
    await link('If Giving Pro ends');
    expect(wordsOn(screen)).not.toMatch(/renew|website|₦/i);
  });
  test('Giving Free is only described: nothing sells the other', async () => {
    await churchAs({ plan: 'free' });
    has({});
    await open(PLAN);
    await words(/Giving Free/);
    expect(wordsOn(screen)).not.toMatch(/₦|website|card or bank/i);
    expect(screen.queryByRole('button', { name: /Get|Renew|Pay/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /If Giving Pro/ })).toBeNull();
  });
  test('its last days, and after it ended', async () => {
    has({
      plan: 'pro',
      period: { startsAt: on(-31), endsAt: on(-1), graceEndsAt: on(2) },
    });
    const first = await open(PLAN);
    await words(/Your month ended on .* Everything keeps working until/);
    await first.unmount();
    await churchAs({ plan: 'free' });
    has({ lapsedAt: on(-5) });
    await open(PLAN);
    await words(/Giving Pro ended on .* Nothing is deleted\./);
    expect(wordsOn(screen)).not.toMatch(/renew/i);
  });
  test('a payment made on the website is waited for', async () => {
    await churchAs({ plan: 'free' });
    has({ openPurchase: { id: 'p1', status: 'PENDING', checkoutUrl: null } });
    await open(PLAN);
    await words(/We’re waiting for your payment/);
    await press('Check again');
    await words(/Still waiting\./);
  });
  test('if it ends: who still gets in, and what is put away', async () => {
    has({
      plan: 'pro',
      period: { startsAt: on(-3), endsAt: on(27), graceEndsAt: on(30) },
    });
    await open(`${PLAN}/ends`);
    await words(/You go back to Giving Free after \d+ \w+/);
    await words(/Your links, codes and past gifts stay\./);
    await words(/Branch admins, Finance and Viewers can’t/);
    await words(/All your purposes stay/);
  });
  test('with more purposes than Free shows, the owner chooses which stay', async () => {
    const saved = serves('POST', `${MINE}/pro/keep`, ({ body }) => ({
      data: {
        ...keep,
        keep: { ...keep.keep, ...body },
        categoriesChosen: true,
      },
    }));
    const keep = {
      limit: 6,
      categories: Array.from({ length: 7 }, (_, i) => ({
        id: id(1, i + 1),
        name: `Purpose ${i}`,
        giftsLast90Days: 10 - i,
      })),
      admins: [],
      chosen: false,
      categoriesChosen: false,
      keep: {
        categoryIds: Array.from({ length: 6 }, (_, i) => id(1, i + 1)),
        adminId: null,
      },
      paused: { categories: 0, admins: 0 },
    };
    serves('GET', `${MINE}/pro/keep`, () => ({ data: keep }));
    await open(`${PLAN}/ends`);
    await words(/6 of 6 chosen/);
    const seventh = await screen.findByRole('checkbox', { name: /^Purpose 6/ });
    expect(seventh).toBeDisabled();
    await fireEvent.press(
      await screen.findByRole('checkbox', { name: /^Purpose 0/ }),
    );
    await fireEvent.press(
      await screen.findByRole('checkbox', { name: /^Purpose 6/ }),
    );
    await tick();
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  });
});

describe('sending TipMe the details', () => {
  const CHECK = `${PAGE}/check`;
  const NOTHING_YET = {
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
  };
  test('nothing goes while something is missing: each says so', async () => {
    await churchAs({ status: 'pending', verification: 'draft' });
    serves('GET', `${MINE}/verification`, () => ({ data: NOTHING_YET }));
    const sent = serves('POST', `${MINE}/verification/submit`, () => ({
      data: null,
    }));
    await open(CHECK);
    await press('Send to TipMe');
    await words(/Enter the registered name\./);
    await words(/Add this one\./);
    expect(sent).not.toHaveBeenCalled();
  });
  test('a paper is added from the phone’s photos or its files', async () => {
    await churchAs({ status: 'pending', verification: 'draft' });
    serves('GET', `${MINE}/verification`, () => ({ data: NOTHING_YET }));
    await open(CHECK);
    await words(/Registration certificate \(CAC\)/);
    expect(pullChoice('Add a photo')!.all).toEqual([
      'Add a photo',
      'Add a file',
    ]);
  });
  test('only the owner is asked for them', async () => {
    await churchAs({
      status: 'pending',
      verification: 'draft',
      role: 'hq_admin',
    });
    await open(CHECK);
    await words(/The owner sends this/);
    expect(wordsOn(screen)).not.toMatch(/Papers/);
  });
  test('sent: what they sent, while TipMe looks', async () => {
    await churchAs({ status: 'pending', verification: 'submitted' });
    serves('GET', `${MINE}/verification`, () => ({
      data: {
        ...NOTHING_YET,
        state: 'submitted',
        registeredName: 'Grace Chapel Lekki',
        submittedAt: '2026-12-28T09:30:00.000Z',
        missing: [],
      },
    }));
    await open(CHECK);
    await words(/We’re checking your details/);
    await words(/Registered name\s+Grace Chapel Lekki/);
    expect(screen.queryByRole('button', { name: /Send/ })).toBeNull();
  });
  test('checked already: said', async () => {
    await open(CHECK);
    await words(/TipMe has checked Grace Chapel Lekki/);
  });
});
