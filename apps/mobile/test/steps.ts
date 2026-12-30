import { act, fireEvent } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { BackHandler, Platform } from 'react-native';
import type { Ask } from '~/ui/ask';
import { barButton } from './bar-menu';

// A flow's pages (src/shell/flow.tsx) and the questions the app asks.

const drawn = () =>
  screen.queryAllByTestId(/^page:/, { includeHiddenElements: true });
/** The pages open so far, the one in front last, by their keys. */
export const pages = (): string[] =>
  drawn().map((one) => String(one.props.testID).slice(5));
/** The phone's own back: its button, or a finger from the edge. */
export async function goBack(): Promise<void> {
  if (Platform.OS === 'ios')
    return fireEvent(drawn().at(-1)!, 'headerBackButtonClicked');
  const button = barButton('Back');
  if (button) return button.press();
  // No button for it in the bar: the phone still has its own.
  await act(async () =>
    (BackHandler as unknown as { mockPressBack: () => void }).mockPressBack(),
  );
}

type Asked = jest.SpyInstance<void, Parameters<typeof Ask.alert>>;
/** Answers the question on the screen with one of its buttons. */
export async function answer(asked: Asked, button: string): Promise<void> {
  const [title, , buttons = []] = asked.mock.calls.at(-1) ?? [];
  const own = buttons.find((one) => one.text === button);
  if (!own) throw new Error(`No “${button}” under “${title}”`);
  await act(async () => own.onPress?.());
}
/** The way out of the account: over an iPhone's page it is a sheet with a cross, on Android a page of its own. */
export const outOfAccount = () =>
  barButton(Platform.OS === 'android' ? 'Back' : 'Close')!.press();
/** Whether the step in front can be gone back from: while money is on its way it can't. */
export const canLeave = (): boolean =>
  Platform.OS === 'android'
    ? Boolean(barButton('Back') ?? barButton('Close'))
    : drawn().at(-1)!.props.gestureEnabled !== false;
