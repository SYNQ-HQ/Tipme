import '~/native/boot';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { printAsync } from 'expo-print';
import { screen } from 'expo-router/testing-library';
import { Share } from 'react-native';
import { barButton } from './bar-menu';
import { answer, churchAs, forgetAnswers, MINE, ORG } from './giving-help';
import { giving } from './made-up/parts/giving';
import { open, wordsOn } from './open';
import { linkOf, sharedPictures } from './shared-picture';
import { pullChoice } from './pull';
import { at, button, link, press, words } from './seen';

jest.mock('expo-print', () => ({ printAsync: jest.fn(async () => undefined) }));
jest.mock('react-native-view-shot', () => ({
  captureRef: async () => 'file:///tmp/taken.png',
}));
jest.mock('expo-file-system', () => {
  class File {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts
        .map((part) => (typeof part === 'string' ? part : part.uri))
        .join('/');
    }
    move() {
      return Promise.resolve();
    }
  }
  return { File, Directory: File, Paths: { cache: { uri: 'file:///cache' } } };
});

// An organisation's codes on the iPhone (the board, batch 25): one code at a time, chosen by branch and by
// what it is for, and all of them on paper.
const AT = '/dashboard/giving';
const CODES = `${AT}/codes`;
const PRINT = `${CODES}/print`;
const printed = jest.mocked(printAsync);
const code = (name: string) =>
  screen.findByRole('image', { name: `Code for ${name}` }, { timeout: 4000 });
afterEach(() => {
  forgetAnswers();
  giving.reset?.();
  printed.mockClear();
});

describe('its codes', () => {
  test('the whole organisation’s first, then any branch and purpose', async () => {
    await open(CODES);
    await code('Grace Chapel Lekki');
    await words(/Scan to give/);
    expect(pullChoice('Every branch')!.all).toEqual([
      'Every branch',
      'Lekki',
      'Ajah',
      'Yaba',
    ]);
    expect(pullChoice('They choose')!.all).toEqual([
      'They choose',
      'Tithes',
      'Offerings',
      'Thanksgiving',
      'Building fund',
      'Welfare',
    ]);
    await pullChoice('Tithes')!.press();
    await code('Tithes');
    // Another branch keeps what it was for.
    await pullChoice('Ajah')!.press();
    await code('Ajah, Tithes');
    await words(/Ajah, Tithes/);
  });
  test('the one in sight is shared, with its link', async () => {
    const shared = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    await open(CODES);
    await code('Grace Chapel Lekki');
    await pullChoice('Yaba')!.press();
    await act(async () => barButton('Share this code')!.press());
    await waitFor(() => expect(sharedPictures(shared)).toHaveLength(1));
    expect(sharedPictures(shared)[0]).toMatchObject(
      linkOf('https://www.usetipme.xyz/give/grace-chapel-lekki/yaba'),
    );
    shared.mockRestore();
  });
  test('all are printed, or only the one that was chosen', async () => {
    await open(CODES);
    await code('Grace Chapel Lekki');
    await words(/Print codes\s+24/);
    await pullChoice('Tithes')!.press();
    await words(/Print codes\s+1\b/);
    await fireEvent.press(await link(/^Print codes/));
    await at(PRINT);
    await button('Print 1 page');
  });
  test('without branches there is only what it is for', async () => {
    await churchAs({ branchesOn: false });
    await open(CODES);
    await code('Grace Chapel Lekki');
    expect(pullChoice('Every branch')).toBeNull();
    expect(pullChoice('Tithes')).not.toBeNull();
  });
  test('before TipMe has checked it there is no code, and the owner is sent to the check', async () => {
    await churchAs({ status: 'pending', verification: 'draft' });
    await open(CODES);
    await words(/Your codes come once TipMe has checked you/);
    await link('Send your details');
    expect(wordsOn(screen)).not.toMatch(/Print/);
    expect(barButton('Share this code')).toBeNull();
  });
  test('paused by TipMe: none for now, and nothing to send', async () => {
    await churchAs({ status: 'suspended' });
    await open(CODES);
    await words(/No codes while you’re paused/);
    expect(
      screen.queryByRole('link', { name: 'Send your details' }),
    ).toBeNull();
  });
  test('a branch admin whose branch is closed has none now', async () => {
    await churchAs({ role: 'branch_admin' });
    answer('GET', `${MINE}/branches`, () => ({
      data: [
        { id: 'b1', slug: 'ajah', name: 'Ajah', city: 'Lagos', closed: true },
      ],
    }));
    await open(CODES);
    await words(/No codes now/);
  });
  test('they didn’t load: trying again', async () => {
    answer('GET', `${MINE}/categories`, () => ({
      status: 500,
      error: { code: 'INTERNAL_ERROR' },
    }));
    await open(CODES);
    await words(/didn’t load/);
    forgetAnswers();
    await press('Try again');
    await code('Grace Chapel Lekki');
  });
});

describe('on paper', () => {
  test('printing one prints that page alone, with its name and code on it', async () => {
    await open(
      `${PRINT}?org=${ORG}&code=${encodeURIComponent('/give/grace-chapel-lekki/tithes')}`,
    );
    await press('Print 1 page');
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
  test('or every one of them, as table cards, in purple', async () => {
    await open(PRINT);
    await button('Print 24 pages');
    await words(/Size\s+A5/);
    await fireEvent.press(
      await screen.findByRole('radio', { name: 'Table card' }),
    );
    await words(/Size\s+A6/);
    await fireEvent.press(await screen.findByRole('radio', { name: 'Purple' }));
    await press('Print 24 pages');
    await waitFor(() => expect(printed).toHaveBeenCalledTimes(1));
    const { html } = printed.mock.calls[0]![0] as { html: string };
    expect(html.match(/class="page"/g)).toHaveLength(24);
    expect(html).toContain('#7a32f9');
  });
  test('which ones is chosen here too', async () => {
    await open(PRINT);
    await button('Print 24 pages');
    await pullChoice('Lekki, Welfare')!.press();
    await button('Print 1 page');
    await pullChoice('All 24')!.press();
    await button('Print 24 pages');
  });
  test('a code that isn’t used any more says so, and the others are still there', async () => {
    await open(
      `${PRINT}?code=${encodeURIComponent('/give/grace-chapel-lekki/old')}`,
    );
    await words(/That code isn’t used now/);
    await pullChoice('All 24')!.press();
    await button('Print 24 pages');
  });
  test('before TipMe has checked it, nothing is printed', async () => {
    await churchAs({ status: 'pending', verification: 'submitted' });
    await open(PRINT);
    await words(/Your codes come once TipMe has checked you/);
    await link('See what you sent');
    expect(screen.queryByRole('button', { name: /^Print/ })).toBeNull();
  });
});
