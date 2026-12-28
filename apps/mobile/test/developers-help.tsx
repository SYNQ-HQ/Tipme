import { fireEvent } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import type { DemoPart } from '~/demo/answer';
import { developers } from '~/demo/parts/developers';

type Route = NonNullable<DemoPart['routes']>[number];
const DEV = '/v1/me/developer';
export const APP = 'app_demo000000000000Bookings';
export const HOOK = 'we_demo00000000000000000001';
let added = 0;

/** What the server says instead, for one test: the path after the developer routes' own start. */
export function answer(
  method: string,
  path: string,
  what: Route[2],
  pattern = new RegExp(`^${DEV}${path}$`),
): jest.Mock {
  const spy = jest.fn(what);
  developers.routes!.unshift([method, pattern, spy as Route[2]]);
  added += 1;
  return spy;
}
export const forgetAnswers = () => {
  developers.routes!.splice(0, added);
  added = 0;
  developers.reset?.();
};
/** Counts how often something is asked of the demo, which still answers. */
export function watch(method: string, path: string): jest.Mock {
  const route = developers.routes!.find(
    ([verb, pattern]) => verb === method && pattern.test(`${DEV}${path}`),
  )!;
  return answer(method, path, route[2], route[1]);
}

export const button = (name: string | RegExp) =>
  screen.getByRole('button', { name });
export const press = async (name: string | RegExp) =>
  fireEvent.press(await screen.findByRole('button', { name }));
export const type = async (label: string, text: string) =>
  fireEvent.changeText(await screen.findByLabelText(label), text);
