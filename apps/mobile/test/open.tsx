import {
  fireEvent,
  type screen as Screen,
} from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { shareAsync } from 'expo-sharing';
import { Platform, type Share } from 'react-native';
import { startOver } from './made-up';

/** One map of pages for both phones. */
export const ROUTES = './src/app';

/** For what only an iPhone has, in a file both phones run. */
export const onIphone = Platform.OS === 'ios' ? test : test.skip;

/** Opens the app, signed in as the made-up Adaeze, at one of its addresses, as a phone does with a link. */
export async function open(path: string) {
  startOver();
  // Some files have their own.
  if (jest.isMockFunction(shareAsync)) shareAsync.mockClear();
  await renderRouter(ROUTES, { initialUrl: path });
  return screen;
}

/** Turns a switch over: the iPhone's is the phone's own, which says what it became; Android's is pressed. */
export function flip(
  own: ReturnType<(typeof Screen)['getByRole']>,
): Promise<void> {
  return own.type === 'RCTSwitch'
    ? fireEvent(own, 'valueChange', !own.props.value)
    : fireEvent.press(own);
}

/** Whether a switch is on, on either phone. */
export const isOn = (own: ReturnType<(typeof Screen)['getByRole']>): boolean =>
  Boolean(
    own.type === 'RCTSwitch'
      ? own.props.value
      : (own.props.accessibilityState as { checked?: boolean } | undefined)
          ?.checked,
  );

/** The link that was given to the phone's own sharing: an iPhone has a place for one, Android takes it as words. */
export function sharedLink(
  share: jest.SpyInstance<unknown, Parameters<typeof Share.share>>,
): string | undefined {
  const said = share.mock.calls.at(-1)?.[0];
  if (!said) return undefined;
  return 'url' in said ? said.url : said.message.match(/https:\S+/g)?.at(-1);
}

/**
 * Every word on the screen, in order, with its name from the phone's own bar: the screens under it and the
 * other tabs, which nobody sees, don't count.
 */
export function wordsOn({ toJSON }: { toJSON: typeof screen.toJSON }): string {
  const read = (node: unknown): string[] => {
    if (typeof node === 'string') return [node];
    if (Array.isArray(node)) return node.flatMap(read);
    const one = node as {
      type?: string;
      props?: Record<string, unknown>;
      children?: unknown[];
    } | null;
    if (/^RNS.*Screen/.test(one?.type ?? '') && one?.props?.['aria-hidden'])
      return [];
    const title =
      one?.type === 'RNSScreenStackHeaderConfig' ? one.props?.title : null;
    return [
      ...(typeof title === 'string' ? [title] : []),
      ...read(one?.children ?? []),
    ];
  };
  return read(toJSON() as never).join(' ');
}
