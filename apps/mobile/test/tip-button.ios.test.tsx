import '~/native/boot';
import { act, fireEvent } from '@testing-library/react-native';
import { router } from 'expo-router';
import { screen } from 'expo-router/testing-library';
import { Share } from 'react-native';
import { apiFetch } from '@/lib/session-client';
import { json, stubServer } from './growing-server';
import { open, wordsOn } from './open';
import { pullChoice } from './pull';

/** The tip button for a website, on the iPhone (the board, batch 23). */

const mockCopied = jest.fn(async (_: string) => true);
jest.mock('expo-clipboard', () => ({
  setStringAsync: (text: string) => mockCopied(text),
}));

const PATH = '/dashboard/developers/button';
const server = stubServer();
beforeEach(() => {
  localStorage.clear();
  mockCopied.mockClear();
});
const words = () => wordsOn(screen).replace(/ +/g, ' ');
const button = (name: string) => screen.getByRole('button', { name });
const pick = (name: string) =>
  fireEvent.press(screen.getByRole('radio', { name }));
const copied = async (label = 'Copy code') => {
  await fireEvent.press(button(label));
  return mockCopied.mock.lastCall?.[0] ?? '';
};

test('the code copied is the button as it looks, in its colour and its words', async () => {
  await open(PATH);
  await screen.findByLabelText('Preview: a button, Tip Adaeze');
  expect(words()).toContain('Paste it where the button should go.');
  await pick('Black');
  await fireEvent.changeText(screen.getByLabelText('Words'), 'Buy me lunch');
  expect(screen.getByLabelText('Preview: a button, Buy me lunch')).toBeTruthy();
  const code = await copied();
  expect(code).toContain('<script');
  expect(code).toContain('Buy me lunch');
  expect(code).toContain('black');
  // The code itself is for the website's owner to paste, not to read here.
  expect(words()).not.toContain('<script');
});

test('words the button can’t carry are said beside it, and nothing is copied', async () => {
  await open(PATH);
  await screen.findByLabelText('Preview: a button, Tip Adaeze');
  await fireEvent.changeText(screen.getByLabelText('Words'), '<b>Tip</b>');
  expect(words()).toContain('Use plain words only');
  expect(button('Copy code')).toBeDisabled();
  // A badge has no words of its own.
  await pick('Badge');
  expect(screen.queryByLabelText('Words')).toBeNull();
  expect(button('Copy code')).toBeEnabled();
});

test('a card has the amounts that are ticked, and needs one', async () => {
  await open(`${PATH}?tab=qr`);
  await screen.findByLabelText('Preview: a button, Tip Adaeze');
  await pick('Card');
  // It has one look, so there is no colour to choose.
  expect(screen.queryByRole('radio', { name: 'Black' })).toBeNull();
  const amounts = screen.getAllByRole('checkbox');
  expect(amounts.length).toBeGreaterThan(1);
  for (const one of amounts) expect(one).toBeChecked();
  for (const one of amounts) await fireEvent.press(one);
  expect(words()).toContain('Pick at least one amount.');
  expect(button('Copy code')).toBeDisabled();
  await fireEvent.press(amounts[0]!);
  expect(button('Copy code')).toBeEnabled();
});

test('a site without scripts gets another code; just a link can start at an amount and be named', async () => {
  await open(PATH);
  await screen.findByLabelText('Preview: a button, Tip Adaeze');
  expect(pullChoice('Most websites')!.on).toBe(true);
  await pullChoice('Sites without scripts')!.press();
  expect(words()).toContain('For sites that don’t allow scripts.');
  expect(await copied()).toContain('<iframe');
  await pullChoice('Just a link')!.press();
  expect(words()).toContain('usetipme.xyz/@adaeze');
  await fireEvent.changeText(
    screen.getByLabelText('Name for this place'),
    'two words!',
  );
  expect(words()).toContain('Use letters, numbers and dashes only');
  expect(button('Copy link')).toBeDisabled();
  await fireEvent.changeText(
    screen.getByLabelText('Name for this place'),
    'website',
  );
  await fireEvent.changeText(screen.getByLabelText('Start at, in ₦'), '2000');
  expect(await copied('Copy link')).toMatch(/@adaeze\?.*src=website/);
  expect(mockCopied.mock.lastCall?.[0]).toContain('2000');
});

test('a link to one way of adding it shows that way, though the page is already open', async () => {
  await open(PATH);
  await screen.findByLabelText('Preview: a button, Tip Adaeze');
  await act(async () => router.navigate(`${PATH}?tab=link` as never));
  expect(await screen.findByLabelText('Name for this place')).toBeTruthy();
});

test('it can be sent to whoever looks after the website', async () => {
  const share = jest
    .spyOn(Share, 'share')
    .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  await open(PATH);
  await screen.findByLabelText('Preview: a button, Tip Adaeze');
  await fireEvent.press(button('Send it to someone'));
  expect(share).toHaveBeenCalledWith({
    message: expect.stringContaining('<script'),
  });
  share.mockRestore();
});

test('a page that isn’t open yet has no button to give', async () => {
  const me = await apiFetch<object>('/v1/me/profile');
  const data = { ...(me.ok ? me.data : {}), pageState: 'not_live' };
  server.answers['GET /v1/me/profile'] = () => json({ data });
  await open(PATH);
  await screen.findByText('Your page isn’t open yet');
  expect(screen.queryByRole('button', { name: 'Copy code' })).toBeNull();
});
