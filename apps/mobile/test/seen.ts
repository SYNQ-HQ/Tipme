import { fireEvent, waitFor } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { wordsOn } from './open';

// Finding things on the page in front, with time for it to be read first.

const wait = { timeout: 4000 };
export const link = (name: string | RegExp) =>
  screen.findByRole('link', { name }, wait);
export const button = (name: string | RegExp) =>
  screen.findByRole('button', { name }, wait);
export const words = (expected: string | RegExp) =>
  waitFor(
    () =>
      typeof expected === 'string'
        ? expect(wordsOn(screen)).toContain(expected)
        : expect(wordsOn(screen)).toMatch(expected),
    wait,
  );
export const press = async (name: string | RegExp) =>
  fireEvent.press(await button(name));
export const follow = async (name: string | RegExp) =>
  fireEvent.press(await link(name));
export const type = async (label: string | RegExp, text: string) =>
  fireEvent.changeText(
    await screen.findByLabelText(label, undefined, wait),
    text,
  );
export const at = (path: string) =>
  waitFor(() => expect(screen).toHavePathname(path), wait);
