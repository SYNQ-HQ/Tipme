import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import * as Print from 'expo-print';
import { screen } from 'expo-router/testing-library';
import { Share } from 'react-native';
import { barButton } from './bar-menu';
import { API, AT, changed, manager, PEOPLE, seenAs } from './business-help';
import { json, refused, stubServer } from './growing-server';
import { open, sharedLink, wordsOn } from './open';
import { pullChoice } from './pull';
import { at, button, follow, link, press, type, words } from './seen';
import { answer } from './steps';
import { Ask } from '~/ui/ask';

jest.mock('expo-print', () => ({ printAsync: jest.fn(async () => undefined) }));

// A business's places and their codes, its details and its plan on the iPhone (the board, batch 24).
const server = stubServer();
const CODES = `${AT}/codes`;
const DETAILS = `${AT}/details`;
const YABA = '888ee8a3-2596-4419-b280-7e2aae6f2ebd';
let asked: jest.SpyInstance;
beforeEach(() => {
  asked = jest.spyOn(Ask, 'alert').mockImplementation(() => undefined);
  jest.mocked(Print.printAsync).mockClear();
});
afterEach(() => asked.mockRestore());

describe('its codes', () => {
  test('each place has its code, its link to share and its own page', async () => {
    const shared = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    await open(CODES);
    await screen.findByLabelText('QR code for Yaba', undefined, {
      timeout: 4000,
    });
    await words('14 Herbert Macaulay Way, Lagos');
    await press('Share Yaba');
    expect(sharedLink(shared)).toBe('https://www.usetipme.xyz/b/mama-put/yaba');
    shared.mockRestore();
    await link('Print codes');
    await follow('Edit Yaba');
    await at(`${CODES}/place/${YABA}`);
  });
  test('a new place joins the list', async () => {
    await open(CODES);
    await screen.findByLabelText('QR code for Yaba');
    await barButton('Add a place')!.press();
    await at(`${AT}/place`);
    await type('Name', 'Ajah');
    expect(screen.getByLabelText('End of the link').props.value).toBe('ajah');
    await type('Address', '3 Ado Road, Ajah');
    await barButton('Add')!.press();
    await at(CODES);
    await words(/Ajah\s+3 Ado Road, Ajah/);
  });
  test('one with nothing in it says what is missing', async () => {
    await open(`${AT}/place`);
    await screen.findByLabelText('Name');
    await barButton('Add')!.press();
    await words(/Add a name|Enter|Use/);
    expect(screen).toHavePathname(`${AT}/place`);
  });
  test('while TipMe checks it: no code, nothing to print', async () => {
    await seenAs(server, (was) => ({ ...was, status: 'pending' }));
    await open(CODES);
    await words(/Codes work once TipMe has checked/);
    expect(screen.queryByRole('link', { name: 'Print codes' })).toBeNull();
    expect(screen.queryByLabelText(/^QR code/)).toBeNull();
  });
  test('the codes didn’t load', async () => {
    server.answers[`GET ${API}/codes`] = () => refused('INTERNAL_ERROR');
    await open(CODES);
    await words(/codes didn’t load/);
    server.answers = {};
    await press('Try again');
    await screen.findByLabelText('QR code for Yaba');
  });
  test('a manager adds no place and closes none', async () => {
    await seenAs(server, manager);
    await open(CODES);
    await words(/Yaba/);
    expect(barButton('Add a place')).toBeNull();
    await follow('Edit Yaba');
    await words(/printed codes keep working/);
    expect(
      screen.queryByRole('button', { name: 'Close this place' }),
    ).toBeNull();
  });
});

describe('one place', () => {
  const PLACE = `${CODES}/place/${YABA}`;
  test('its name and address change; its link never does', async () => {
    await open(PLACE);
    await words(/…\/mama-put\/yaba/);
    await words('The link stays, so printed codes keep working.');
    expect(barButton('Save')!.off).toBe(true);
    await type('Name', 'Yaba Tech');
    await barButton('Save')!.press();
    await waitFor(() =>
      expect(server.sent.at(-1)!.body).toEqual({
        name: 'Yaba Tech',
        address: '14 Herbert Macaulay Way, Lagos',
      }),
    );
    await words(/Yaba Tech/);
  });
  test('closing it asks first', async () => {
    await open(PLACE);
    await press('Close this place');
    expect(asked).toHaveBeenCalledWith(
      'Close Yaba?',
      'Its page stops showing. The people there stay on your team.',
      expect.anything(),
    );
    await answer(asked, 'Close');
    await at(CODES);
    await words(/Yaba is closed/);
    await words(/Closed\s+Yaba/);
  });
  test('one that isn’t there', async () => {
    await open(`${CODES}/place/none`);
    await words(/We can’t find this place/);
  });
});

describe('printing', () => {
  const PRINT = `${CODES}/print`;
  test('every place, or one, on the paper chosen', async () => {
    await open(PRINT);
    await words(/Pages\s+2/);
    await words(/Size\s+A5/);
    expect(pullChoice('Every place')!.all).toEqual([
      'Every place',
      'Admiralty Way',
      'Yaba',
    ]);
    await pullChoice('Yaba')!.press();
    await words(/Pages\s+1/);
    await fireEvent.press(
      await screen.findByRole('radio', { name: 'Table card' }),
    );
    await words(/Size\s+A6/);
    await press('Print');
    await waitFor(() => expect(Print.printAsync).toHaveBeenCalledTimes(1));
  });
  test('one person’s badge', async () => {
    await open(`${PRINT}?member=${PEOPLE.zuri}`);
    await words(/Pages\s+1/);
    await screen.findByLabelText(/^Badge for Zuri/);
  });
  test('nothing to print until TipMe has checked it', async () => {
    await seenAs(server, (was) => ({ ...was, status: 'pending' }));
    await open(PRINT);
    await words(/Codes work once TipMe has checked/);
    expect(screen.queryByRole('button', { name: 'Print' })).toBeNull();
  });
});

describe('its details', () => {
  test('who it is, and what is set', async () => {
    await open(DETAILS);
    await words(/Mama Put Lekki\s+www\.usetipme\.xyz\/b\/mama-put/);
    await link('Contact for TipMe');
    await link('Bank account, Pretend bank ••4417');
    await link('Plan, Business Pro');
    await link('Ask to change the name or address');
    await button('Change your logo');
    expect(barButton('See it as a customer')).not.toBeNull();
  });
  test('stopping: another owner is needed first', async () => {
    await open(DETAILS);
    await press('Stop running this business');
    expect(asked.mock.calls[0]!.slice(0, 2)).toEqual([
      'Add another owner first',
      'You’re the only one, and the business needs somebody to run it.',
    ]);
    await answer(asked, 'Invite');
    await at(`${AT}/invite`);
    expect(
      await screen.findByRole('radio', { name: 'Owner', checked: true }),
    ).toBeOnTheScreen();
  });
  test('with another owner it asks, and leaves for the account’s own place', async () => {
    server.answers[`GET ${API}/managers`] = () =>
      new Response(
        JSON.stringify({
          data: [
            { managerId: 'one', role: 'owner', name: 'Adaeze Okon', you: true },
            { managerId: 'two', role: 'owner', name: 'Second', you: false },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    server.answers[`POST ${API}/managers/one/remove`] = () =>
      new Response('{"data":null}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    await open(DETAILS);
    await press('Stop running this business');
    expect(asked.mock.calls[0]!.slice(0, 2)).toEqual([
      'Stop running Mama Put Lekki?',
      'Another owner can invite you again.',
    ]);
    await answer(asked, 'Stop');
    await at('/dashboard');
  });
  test('a manager reads it and changes nothing', async () => {
    await seenAs(server, manager);
    await open(DETAILS);
    await words(/Mama Put Lekki/);
    for (const name of [/^Contact/, /^Bank/, /^Ask to change/])
      expect(screen.queryByRole('link', { name })).toBeNull();
    expect(screen.queryByRole('button', { name: /logo/ })).toBeNull();
    await words(/Only an owner can change these\./);
    // Only an owner can take someone off it, themselves included: the server refuses anyone else.
    expect(
      screen.queryByRole('button', { name: 'Stop running this business' }),
    ).toBeNull();
  });
  test('who TipMe writes to', async () => {
    await open(`${DETAILS}/contact`);
    await words('Customers don’t see this.');
    await type('Email', 'not an address');
    server.answers[`PATCH ${API}`] = () =>
      json(
        { error: { code: 'VALIDATION_FAILED', fields: ['contactEmail'] } },
        400,
      );
    await barButton('Save')!.press();
    await words('Enter an email address.');
    server.answers = {};
    expect(screen).toHavePathname(`${DETAILS}/contact`);
    await type('Email', 'front@example.com');
    await barButton('Save')!.press();
    await waitFor(() =>
      expect(JSON.stringify(server.sent.at(-1)!.body)).toContain(
        'front@example.com',
      ),
    );
  });
  test('the plan: until when, how much is used, and nothing to buy', async () => {
    await open(`${DETAILS}/plan`);
    await words(/Business Pro/);
    await words(/People\s+7 of 25/);
    await words(/Places\s+2 of 25/);
    expect(wordsOn(screen)).not.toMatch(/website|Buy|Pay by|₦/);
  });
  test('when its month has ended: until when they keep it, and still nothing to buy', async () => {
    const day = 86_400_000;
    changed<Record<string, unknown>>(server, `${API}/pro`, (was) => ({
      ...was,
      plan: 'pro',
      next: null,
      openPurchase: null,
      paymentUnderReview: false,
      current: {
        startsAt: new Date(Date.now() - 31 * day).toISOString(),
        endsAt: new Date(Date.now() - day).toISOString(),
        graceEndsAt: new Date(Date.now() + 2 * day).toISOString(),
      },
    }));
    for (const path of [AT, `${DETAILS}/plan`]) {
      const shown = await open(path);
      await words(path === AT ? /You keep it until \d+ \w+/ : /Until \d+ \w+/);
      expect(wordsOn(shown)).not.toMatch(/website|Pay (by|now|for)|Renew now/);
      await shown.unmount();
    }
  });
});
