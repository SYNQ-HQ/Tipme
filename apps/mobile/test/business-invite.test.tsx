import '~/native/boot';
import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Share } from 'react-native';
import { barButton } from './bar-menu';
import { API, AT, manager, seenAs } from './business-help';
import { json, refused, stubServer } from './growing-server';
import { answerFrom } from './made-up/answer';
import { PARTS } from './made-up/parts';
import { open, wordsOn } from './open';
import { pullChoice } from './pull';
import { at, button, press, type, words } from './seen';

// Asking someone to join a business, and adding a business, on the iPhone (the board, batch 24).
const server = stubServer();
const INVITE = `${AT}/invite`;
const YABA = '888ee8a3-2596-4419-b280-7e2aae6f2ebd';
const asked = () =>
  server.sent.filter((one) => one.url === `${API}/invitations`);

describe('inviting', () => {
  test('a team member by email, at the place chosen; the list has them', async () => {
    await open(INVITE);
    await type('Email', 'not an email');
    await barButton('Send')!.press();
    await words('Enter an email address.');
    expect(asked()).toHaveLength(0);
    await pullChoice('Yaba')!.press();
    await type('Email', 'sade@example.com');
    await barButton('Send')!.press();
    await at(`${AT}`);
    await words('Invitation sent');
    expect(asked()[0]!.body).toMatchObject({
      kind: 'staff',
      locationId: YABA,
      target: { kind: 'email', email: 'sade@example.com' },
    });
  });
  test('an owner needs the code from the inviter’s own email', async () => {
    await open(`${INVITE}?as=owner`);
    await words(
      'An owner can change the bank and withdraw. We’ll email you a code first.',
    );
    expect(pullChoice('Yaba')).toBeNull();
    await type('Email', 'ngozi@example.com');
    await barButton('Email me a code')!.press();
    await words('Enter the code to invite an owner.');
    server.answers[`POST ${API}/invitations`] = () =>
      refused('CODE_INVALID', 400);
    await type('6-digit code', '111111');
    await words(/code/i);
    await waitFor(() => expect(asked()).toHaveLength(1));
    server.answers = {};
    await type('6-digit code', '123456');
    await at(AT);
    expect(asked().at(-1)!.body).toMatchObject({
      role: 'owner',
      emailCode: '123456',
    });
  });
  test('a link for any chat works once, and is shared', async () => {
    const shared = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    await open(INVITE);
    await screen.findByRole('radio', { name: 'Team member' });
    await pullChoice('Link for any chat')!.press();
    expect(screen.queryByLabelText('Email')).toBeNull();
    await barButton('Make a link')!.press();
    await words('It works once, for 7 days. Send it to one person.');
    await press('Share');
    expect(shared).toHaveBeenCalledTimes(1);
    await button('Copy link');
    await barButton('Done')!.press();
    await at(AT);
    shared.mockRestore();
  });
  test('by username: found, chosen, asked', async () => {
    server.answers[`GET ${API}/invitees?q=sade`] = () =>
      json({ data: [{ handle: 'sade', displayName: 'Sade O.' }] });
    await open(INVITE);
    await screen.findByRole('radio', { name: 'Team member' });
    await pullChoice('TipMe username')!.press();
    await type('Username', '@sade');
    await barButton('Send')!.press();
    await words('Choose who to invite from the list.');
    await waitFor(() => expect(wordsOn(screen)).toContain('Sade O.'), {
      timeout: 4000,
    });
    await fireEvent.press(
      await screen.findByRole('radio', { name: /Sade O\./ }),
    );
    await barButton('Send')!.press();
    await at(AT);
    expect(asked()[0]!.body).toMatchObject({
      target: { kind: 'user', handle: 'sade' },
    });
  });
  test('a manager invites team members only, at their own place', async () => {
    await seenAs(server, manager);
    await open(INVITE);
    await words(/Place\s+Yaba/);
    expect(screen.queryByRole('radio', { name: 'Owner' })).toBeNull();
  });
  test('no room for one more: it says so, and who still can be', async () => {
    await seenAs(server, (was) => ({
      ...was,
      usage: { ...was.usage!, staff: { used: 25, limit: 25 } },
    }));
    await open(INVITE);
    await words(/All 25/);
    expect(wordsOn(screen)).not.toMatch(/₦|month/);
    await press('Invite a manager or owner');
    await type('Email', 'boss@example.com');
    await barButton('Send')!.press();
    await at(AT);
  });
});

describe('a new business', () => {
  const APPLY = '/dashboard/business/apply';
  test('marks what is wrong and keeps what was typed; then it opens, being checked', async () => {
    await open(APPLY);
    await type('Business name', 'Bukka & Co');
    expect(screen.getByLabelText('Business link').props.value).toBe(
      'bukka-and-co',
    );
    await words('The link can’t change once TipMe has checked it.');
    server.answers['POST /v1/me/businesses'] = () =>
      json(
        {
          error: {
            code: 'VALIDATION_FAILED',
            fields: ['location.name', 'location.address'],
          },
        },
        400,
      );
    await barButton('Send')!.press();
    await words(/Enter a name, up to 60 characters/);
    expect(screen.getByLabelText('Business name').props.value).toBe(
      'Bukka & Co',
    );
    const made = (await (await answerFrom(PARTS, API)).json()) as {
      data: object;
    };
    server.answers['POST /v1/me/businesses'] = () =>
      json({ data: { ...made.data, name: 'Bukka & Co' } }, 201);
    await type('Place name', 'Yaba');
    await type('Place address', '3 Commercial Avenue, Yaba');
    await barButton('Send')!.press();
    await at(AT);
    await words('Thanks. We’re checking Bukka & Co.');
  });
  test('it didn’t send: everything typed is still there', async () => {
    await open(APPLY);
    await type('Business name', 'Bukka & Co');
    server.answers['POST /v1/me/businesses'] = () => refused('INTERNAL_ERROR');
    await barButton('Send')!.press();
    await words(/Everything you typed is still here\./);
  });
});
