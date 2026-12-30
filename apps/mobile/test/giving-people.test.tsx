import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Share } from 'react-native';
import { say } from '~/ui/toast';
import { barButton } from './bar-menu';
import { answer as serves, churchAs, forgetAnswers, MINE } from './giving-help';
import { giving } from './made-up/parts/giving';
import { flip, isOn, open, wordsOn } from './open';
import { pullChoice } from './pull';
import { at, button, follow, link, press, type, words } from './seen';
import { answer } from './steps';
import { Ask } from '~/ui/ask';

// Who helps run an organisation, and asking someone to, on the iPhone (the board, batch 25).
const AT = '/dashboard/giving';
const PEOPLE = `${AT}/people`;
const INVITE = `${AT}/invite`;
const FAILS = { status: 500, error: { code: 'INTERNAL_ERROR' } };
const id = (kind: number, n: number) =>
  `a1c0de0${kind}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const person = (n: number, more: Record<string, unknown>) => ({
  adminId: id(3, n),
  you: false,
  joinedAt: '2026-10-06T10:20:00.000Z',
  mayWithdraw: false,
  ...more,
});
const OWNER = person(1, { role: 'owner', name: 'Adaeze Okon', you: true });
const CHINEDU = person(2, { role: 'hq_admin', name: 'Chinedu Obi' });
const team = (...rows: unknown[]) =>
  serves('GET', `${MINE}/admins`, () => ({ data: rows }));
const invited = (...rows: unknown[]) =>
  serves('GET', `${MINE}/invitations`, () => ({ data: rows }));
let asked: jest.SpyInstance;
beforeEach(() => {
  asked = jest.spyOn(Ask, 'alert').mockImplementation(() => undefined);
});
afterEach(() => {
  asked.mockRestore();
  forgetAnswers();
  giving.reset?.();
  // It would outlive its test.
  say('');
});
const tap = (name: string) => act(async () => barButton(name)!.press());

describe('People', () => {
  test('who helps and as what, then who is still to answer', async () => {
    await open(PEOPLE);
    await link('Chinedu Obi, Can withdraw, HQ admin');
    await link('Tobi Lawal, Ajah, Branch admin');
    await link('Halima Yusuf, Finance');
    await link(/^funmi\.bello@example\.com, Viewer\. Works until /);
    await words(/Adaeze Okon, you\s+Owner/);
    expect(screen.queryByRole('link', { name: /^Adaeze/ })).toBeNull();
    expect(barButton('Invite someone')).not.toBeNull();
  });
  test('those Giving Free has no room for are apart, and can still be removed', async () => {
    team(
      OWNER,
      CHINEDU,
      person(3, { role: 'finance', name: 'Halima Yusuf', paused: true }),
    );
    invited();
    await churchAs({ plan: 'free' });
    await open(PEOPLE);
    await words(/Can’t get in now\s+/);
    await words(/Giving Pro ended, and Giving Free has no room for them\./);
    await follow('Halima Yusuf, Finance');
    await words('They can’t get in on Giving Free.');
    await button('Remove');
    expect(wordsOn(screen)).not.toMatch(/renew|website|get Giving Pro/i);
  });
  test('paused by TipMe: nobody new, but anyone can still be stopped', async () => {
    await churchAs({ status: 'suspended' });
    await open(PEOPLE);
    await words(
      'You can’t invite people while TipMe has paused Grace Chapel Lekki.',
    );
    expect(barButton('Invite someone')).toBeNull();
    await follow(/^Halima Yusuf/);
    await button('Remove');
  });
  test('they didn’t load', async () => {
    serves('GET', `${MINE}/admins`, () => FAILS);
    await open(PEOPLE);
    await button('Try again');
    forgetAnswers();
    await press('Try again');
    await link(/^Chinedu Obi/);
  });
});

describe('one of them', () => {
  const show = async (name: RegExp) => {
    await open(PEOPLE);
    await follow(name);
  };
  test('what they do, and whether they may withdraw: the owner says', async () => {
    const put = serves(
      'PUT',
      `${MINE}/admins/${id(3, 2)}/may-withdraw`,
      () => ({ data: null }),
    );
    await show(/^Chinedu Obi/);
    await words(/Role\s+HQ admin/);
    await words(/Runs everything except the plan/);
    await words(
      'To your organisation’s bank only. They can’t change the bank.',
    );
    await flip(await screen.findByLabelText('Can withdraw'));
    await waitFor(() => expect(put).toHaveBeenCalledTimes(1));
    expect(put.mock.calls[0]![0].body).toEqual({ mayWithdraw: false });
    await words('Saved');
  });
  test('a refused switch goes back, and says why', async () => {
    serves('PUT', `${MINE}/admins/${id(3, 2)}/may-withdraw`, () => FAILS);
    await show(/^Chinedu Obi/);
    await flip(await screen.findByLabelText('Can withdraw'));
    await words('That didn’t go through. Please try again.');
    expect(isOn(screen.getByLabelText('Can withdraw'))).toBe(true);
  });
  test('anyone else only sees whether they may', async () => {
    await churchAs({ role: 'hq_admin' });
    await show(/^Chinedu Obi/);
    await words(/Can withdraw\s+Yes/);
  });
  test('Finance has a role and no switch', async () => {
    await show(/^Halima Yusuf/);
    await words(/Role\s+Finance/);
    expect(wordsOn(screen)).not.toContain('Can withdraw');
  });
  test('removed only after a yes; the list no longer has them', async () => {
    const gone = serves('POST', `${MINE}/admins/${id(3, 4)}/remove`, () => ({
      data: null,
    }));
    await show(/^Halima Yusuf/);
    await press('Remove');
    expect(asked).toHaveBeenCalledWith(
      'Remove Halima Yusuf?',
      'They can’t open Grace Chapel Lekki any more.',
      expect.anything(),
    );
    expect(gone).not.toHaveBeenCalled();
    team(OWNER, CHINEDU);
    await answer(asked, 'Remove');
    await at(PEOPLE);
    await words('Removed');
    await waitFor(() => expect(wordsOn(screen)).not.toContain('Halima Yusuf'));
  });
  test('a refusal is said there, and nobody leaves', async () => {
    serves('POST', `${MINE}/admins/${id(3, 4)}/remove`, () => FAILS);
    await show(/^Halima Yusuf/);
    await press('Remove');
    await answer(asked, 'Remove');
    await words('That didn’t go through. Please try again.');
    await words(/Role\s+Finance/);
  });
  test('they may stop helping themselves, and leave the organisation', async () => {
    await churchAs({ role: 'hq_admin' });
    team({ ...OWNER, you: false }, { ...CHINEDU, you: true });
    serves('POST', `${MINE}/admins/${id(3, 2)}/remove`, () => ({ data: null }));
    await show(/^Chinedu Obi, you/);
    await press('Stop helping here');
    expect(asked).toHaveBeenCalledWith(
      'Stop helping run Grace Chapel Lekki?',
      'You can’t open it any more. To come back, you need a new invitation.',
      expect.anything(),
    );
    await answer(asked, 'Stop helping');
    await waitFor(() =>
      expect(screen).toHaveSegments(['dashboard', '(tabs)', '(home)']),
    );
  });
  test('someone who has left is said', async () => {
    await open(`${PEOPLE}/${id(3, 9)}`);
    await words('They don’t help run this any more');
  });
});

describe('an invitation still to be answered', () => {
  const show = async () => {
    await open(PEOPLE);
    await follow(/^funmi/);
  };
  test('what it is for and until when; cancelled after a yes', async () => {
    serves('POST', `${MINE}/invitations/${id(4, 1)}/revoke`, () => ({
      data: null,
    }));
    await show();
    await words(/Role\s+Viewer\s+Works until\s+/);
    await press('Cancel invitation');
    invited();
    await answer(asked, 'Cancel invitation');
    await at(PEOPLE);
    await words('Invitation cancelled');
    await waitFor(() => expect(wordsOn(screen)).not.toContain('funmi'));
  });
  test('answered while it was open', async () => {
    serves('POST', `${MINE}/invitations/${id(4, 1)}/revoke`, () => ({
      status: 409,
      error: { code: 'CONFLICT' },
    }));
    await show();
    await press('Cancel invitation');
    await answer(asked, 'Cancel invitation');
    await at(PEOPLE);
    await words('That invitation isn’t open any more');
  });
});

describe('Invite', () => {
  const made = (data: Record<string, unknown> = {}) =>
    serves('POST', `${MINE}/invitations`, () => ({
      data: { id: id(4, 2), ...data },
    }));
  const as = async (name: RegExp) =>
    fireEvent.press(
      await screen.findByRole('radio', { name }, { timeout: 4000 }),
    );
  test('a branch admin, at the branch chosen, by email', async () => {
    const sent = made();
    await open(PEOPLE);
    await link(/^Chinedu/);
    await tap('Invite someone');
    await at(INVITE);
    await as(/^Branch admin/);
    await tap('Send');
    await words('Choose a branch.');
    await pullChoice('Ajah', { on: 'top' })!.press();
    await type('Email', 'sade@example.com');
    await tap('Send');
    await at(PEOPLE);
    await words('Invitation sent');
    expect(sent.mock.calls[0]![0].body).toEqual({
      role: 'branch_admin',
      branchId: id(2, 2),
      target: { kind: 'email', email: 'sade@example.com' },
    });
  });
  test('an email that isn’t one is said beside it, and what was typed stays', async () => {
    serves('POST', `${MINE}/invitations`, () => ({
      status: 422,
      error: {
        code: 'VALIDATION_FAILED',
        fields: ['target.email'],
      },
    }));
    await open(INVITE);
    await type('Email', 'sade');
    await tap('Send');
    await words('Enter an email, like name@example.com.');
    expect(screen.getByLabelText('Email')).toHaveProp('value', 'sade');
  });
  test('a link is shown this once, to share or copy', async () => {
    const shared = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    made({ link: '/dashboard/giving#join=abc' });
    await open(INVITE);
    await type('Email', 'x');
    await pullChoice('Link for any chat')!.press();
    expect(screen.queryByLabelText('Email')).toBeNull();
    await tap('Make a link');
    await words(/It works once, for 7 days\. You won’t see it again/);
    await press('Share');
    expect(JSON.stringify(shared.mock.calls[0]![0])).toContain(
      'https://www.usetipme.xyz/dashboard/giving#join=abc',
    );
    await button('Copy link');
    await tap('Done');
    await at(AT);
    shared.mockRestore();
  });
  test('no branch open to look after: where to start one', async () => {
    serves('GET', `${MINE}/branches`, () => ({ data: [] }));
    await open(INVITE);
    await as(/^Branch admin/);
    await words('You have no open branch yet. Add one in Branches first.');
  });
  test('Giving Free asks an HQ admin only, and says which others Pro has', async () => {
    team(OWNER);
    invited();
    await churchAs({ plan: 'free' });
    await open(INVITE);
    await words(/HQ admin/);
    await words('Giving Pro adds Branch admin, Finance and Viewer.');
    expect(screen.queryByRole('radio', { name: /^Finance/ })).toBeNull();
  });
  test('Giving Free is full: what makes room, and nothing to buy', async () => {
    team(OWNER, CHINEDU);
    invited();
    await churchAs({ plan: 'free' });
    await open(INVITE);
    await words('Giving Free covers one HQ admin');
    await words('Remove them or cancel an invitation first.');
    expect(barButton('Send')).toBeNull();
    expect(screen.queryByLabelText('Email')).toBeNull();
  });
});
