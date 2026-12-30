import {
  fireEvent,
  type screen as Screen,
} from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { Platform } from 'react-native';
import { startOver } from './made-up';

/** Each phone has its own map of the same addresses. */
export const ROUTES = Platform.OS === 'ios' ? './src/app-ios' : './src/app';

/** Opens the app, signed in as the made-up Adaeze, at one of its addresses, as a phone does with a link. */
export async function open(path: string) {
  startOver();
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
