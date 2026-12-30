import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import * as Sharing from 'expo-sharing';
import { screen } from 'expo-router/testing-library';

import { writeAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { say } from '~/ui/toast';
import { json, refused, stubServer } from './growing-server';
import me from './made-up/data/me.json';
import { open, wordsOn } from './open';
import { press, type } from './signed-out';
import { answer, goBack, pages } from './steps';
import { Ask } from '~/ui/ask';

jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(async () => {}) }));
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'cache' },
  File: class {
    create() {}
    write() {}
    delete() {}
  },
}));

// Your data on an iPhone (the board, batch 22): your copies, and closing the account. The phone's own question
// stands for the word the website has typed; the code from the email comes after it, as there.
const server = stubServer();
const asked = jest.spyOn(Ask, 'alert').mockImplementation(() => undefined);
const prompted = jest.spyOn(Ask, 'prompt').mockImplementation(() => undefined);
beforeEach(() => {
  localStorage.clear();
  asked.mockReset();
  prompted.mockReset();
});
afterEach(() => say(''));

const balance = (money: Record<string, string> = {}) => {
  server.answers['GET /v1/me/dashboard'] = () =>
    json({
      data: {
        availableMinor: '0',
        confirmingMinor: '0',
        keptMinor: '0',
        onItsWayMinor: '0',
        refundHeldMinor: '0',
        ...money,
      },
    });
};
const data = async () => {
  await open('/dashboard/settings/data');
  await waitFor(() => expect(pages()).toEqual(['data']));
};
const CODE = '/v1/me/account/close-code';
const END = '/v1/me/account';
const sent = (path: string) => server.sent.filter((one) => one.url === path);

test('each copy goes to the phone’s own sharing', async () => {
  const shared = jest.mocked(Sharing.shareAsync);
  for (const file of ['tips', 'work'])
    server.answers[`GET /v1/me/exports/${file}.csv`] = () =>
      new Response('date,name', { headers: { 'content-type': 'text/csv' } });
  await data();
  const names = () => shared.mock.calls.map(([, told]) => told?.dialogTitle);
  await press('Download places you work');
  await waitFor(() =>
    expect(names()).toEqual([expect.stringMatching(/^tipme-work-.*csv$/)]),
  );
  await press('Download tips');
  await waitFor(() => expect(names().at(-1)).toMatch(/^tipme-tips-.*csv$/));
});
test('a copy that couldn’t be made says so', async () => {
  server.answers['GET /v1/me/exports/tips.csv'] = () =>
    refused('INTERNAL_ERROR');
  await data();
  await press('Download tips');
  await screen.findByText('We couldn’t prepare the file. Please try again.');
});
test('no copy of places to work while businesses are off', async () => {
  server.answers['GET /v1/me/business-roles'] = () => refused('NOT_FOUND', 404);
  await data();
  await screen.findByRole('button', { name: 'Download tips' });
  expect(
    screen.queryByRole('button', { name: 'Download places you work' }),
  ).toBeNull();
});

describe('closing the account', () => {
  test('with money in it: the money first, by name, and nothing to confirm', async () => {
    balance({ availableMinor: '1642500' });
    await data();
    await press('Close account');
    await screen.findByText('You can’t close an account with money in it.');
    expect(pages()).toEqual(['data', 'close']);
    expect(wordsOn(screen)).toContain('₦16,425');
    expect(asked).not.toHaveBeenCalled();
    await fireEvent.press(
      await screen.findByRole('link', { name: 'Withdraw' }),
    );
    await waitFor(() => expect(screen).toHavePathname('/dashboard/withdraw'));
  });
  test('the hidden amount stays hidden', async () => {
    writeAmountsHidden(true);
    balance({ availableMinor: '1642500' });
    await data();
    await press('Close account');
    await screen.findByText('You can’t close an account with money in it.');
    expect(wordsOn(screen)).not.toMatch(/₦\d/);
  });
  test('a page can be turned off instead', async () => {
    balance({ availableMinor: '1642500' });
    await data();
    await press('Close account');
    await fireEvent.press(
      await screen.findByRole('link', { name: 'Pause my page instead' }),
    );
    await waitFor(() => expect(screen).toHavePathname('/dashboard/page'));
  });
  test('money still settling: nothing to do but wait', async () => {
    balance({ confirmingMinor: '1000' });
    await data();
    await press('Close account');
    await screen.findByText(/while money is still confirming/);
    expect(asked).not.toHaveBeenCalled();
    expect(screen.queryByRole('link', { name: 'Withdraw' })).toBeNull();
  });
  test('with the balance unknown there is no way to close it', async () => {
    server.answers['GET /v1/me/dashboard'] = () => refused('INTERNAL_ERROR');
    await data();
    await press('Close account');
    await screen.findByText(
      'We couldn’t check your balance. Please try again.',
    );
    expect(asked).not.toHaveBeenCalled();
  });

  const upToCode = async () => {
    balance();
    server.answers[`POST ${CODE}`] = () => json({ data: { sent: true } }, 202);
    await data();
    await press('Close account');
    await waitFor(() => expect(asked).toHaveBeenCalled());
    await answer(asked, 'Close account');
    await screen.findByLabelText('6-digit code');
  };
  test('the question says what it costs, and Cancel leaves everything', async () => {
    balance();
    await data();
    await press('Close account');
    await waitFor(() => expect(asked).toHaveBeenCalled());
    const [title, body, buttons] = asked.mock.calls[0]!;
    expect(title).toBe('Close your account?');
    expect(body).toMatch(
      /^Your page goes offline and you’re signed out everywhere. You can’t undo this\./,
    );
    expect(buttons!.map(({ text, style }) => [text, style])).toEqual([
      ['Cancel', 'cancel'],
      ['Close account', 'destructive'],
    ]);
    expect(sent(CODE)).toEqual([]);
  });
  test('then the code from the email, and why it was refused', async () => {
    server.answers[`DELETE ${END}`] = () => refused('BUSINESS_LAST_OWNER', 409);
    await upToCode();
    expect(pages()).toEqual(['data', 'close-code']);
    expect(sent(END)).toEqual([]);
    await type('6-digit code', '123456');
    await screen.findByText(/You’re the only owner of a business on TipMe/);
    expect(sent(END).map((one) => one.body)).toEqual([
      { confirm: 'DELETE', emailCode: '123456' },
    ]);
  });
  test('closed: signed out, at the start', async () => {
    server.answers[`DELETE ${END}`] = () => new Response(null, { status: 204 });
    await upToCode();
    await type('6-digit code', '123456');
    await waitFor(() => expect(screen).toHavePathname('/start'));
  });
  test('an old code: a new one can be asked for', async () => {
    server.answers[`DELETE ${END}`] = () => refused('CODE_EXPIRED', 400);
    await upToCode();
    await type('6-digit code', '000000');
    await screen.findByText('That code has expired. Send a new one.');
    await press('Send a new code');
    await waitFor(() => expect(sent(CODE)).toHaveLength(2));
    expect((await screen.findByLabelText('6-digit code')).props.value).toBe('');
  });
  test('back from the code leaves the account as it is', async () => {
    await upToCode();
    await goBack();
    await waitFor(() => expect(pages()).toEqual(['data']));
    expect(sent(END)).toEqual([]);
  });
  test('no email to send a code to: the word is typed', async () => {
    balance();
    server.answers['GET /v1/me/profile'] = () =>
      json({ data: { ...me['/v1/me/profile'].data, emailVerified: false } });
    server.answers[`POST ${CODE}`] = () =>
      refused('EMAIL_VERIFICATION_REQUIRED', 409);
    server.answers[`DELETE ${END}`] = () => refused('HAS_BALANCE', 409);
    await data();
    await press('Close account');
    await waitFor(() => expect(prompted).toHaveBeenCalled());
    const typed = async (word: string) => {
      const buttons = prompted.mock.calls.at(-1)![2] as {
        text: string;
        onPress?: (word: string) => void;
      }[];
      buttons.find((one) => one.text === 'Close account')!.onPress!(word);
    };
    await typed('close it');
    await screen.findByText('Type CLOSE to confirm.');
    expect(server.sent).toEqual([]);
    await typed('CLOSE');
    await screen.findByText(/while money is still confirming/);
    expect(sent(END).map((one) => one.body)).toEqual([{ confirm: 'DELETE' }]);
  });
});
