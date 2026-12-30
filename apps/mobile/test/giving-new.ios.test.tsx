import '~/native/boot';
import { act, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { say } from '~/ui/toast';
import { barButton } from './bar-menu';
import { answer, forgetAnswers } from './giving-help';
import { open } from './open';
import { pullChoice } from './pull';
import { at, type, words } from './seen';

// Adding an organisation people give to, on the iPhone (the board, batch 25).
const NEW = '/dashboard/giving/register';
const POST = '/v1/me/giving/organisations';
const TWO = 'a1c0de00-0000-4000-8000-000000000002';
afterEach(() => {
  forgetAnswers();
  say('');
});
const send = () => act(async () => barButton('Send')!.press());

test('the name suggests its link; sent, its own place opens', async () => {
  const sent = answer('POST', POST, () => ({ data: { id: TWO } }));
  await open(NEW);
  await words('The link can’t change once TipMe has checked it.');
  expect(barButton('Send')!.off).toBe(true);
  await type('Organisation name', 'Hope Chapel');
  await waitFor(() =>
    expect(screen.getByLabelText('Organisation link')).toHaveProp(
      'value',
      'hope-chapel',
    ),
  );
  expect(pullChoice('Mosque')!.all).toHaveLength(5);
  await pullChoice('Mosque')!.press();
  await type('A line or two about you', 'We meet in Yaba.');
  await type('Contact name', 'Adaeze Okon');
  await type('Email', 'adaeze@example.com');
  await send();
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
  expect(sent.mock.calls[0]![0].body).toEqual({
    name: 'Hope Chapel',
    slug: 'hope-chapel',
    type: 'mosque',
    description: 'We meet in Yaba.',
    contactName: 'Adaeze Okon',
    contactEmail: 'adaeze@example.com',
  });
  await at('/dashboard/giving');
  await waitFor(() =>
    expect(screen).toHaveSegments(['dashboard', 'giving', '(tabs)', '(home)']),
  );
});
test('what is wrong is said under its own list, and nothing typed is lost', async () => {
  answer('POST', POST, () => ({
    status: 422,
    error: { code: 'VALIDATION_FAILED', fields: ['slug', 'contactEmail'] },
  }));
  await open(NEW);
  await type('Organisation name', 'Hope Chapel');
  await send();
  await words('Use 3 to 40 small letters, numbers and hyphens.');
  await words('Enter an email, like name@example.com.');
  expect(screen.getByLabelText('Organisation name')).toHaveProp(
    'value',
    'Hope Chapel',
  );
  expect(barButton('Send')!.off).toBe(false);
});
test('it didn’t go: said once at the top', async () => {
  answer('POST', POST, () => ({
    status: 500,
    error: { code: 'INTERNAL_ERROR' },
  }));
  await open(NEW);
  await type('Organisation name', 'Hope Chapel');
  await send();
  await words(/That didn’t send/);
  await words(/Everything you typed is still here\./);
});
