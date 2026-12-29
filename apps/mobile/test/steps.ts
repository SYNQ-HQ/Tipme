import { act, fireEvent } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Alert } from 'react-native';

// A flow's pages (src/shell/flow.ios.tsx) and the phone's own questions, for the iPhone's tests.

const drawn = () =>
  screen.queryAllByTestId(/^page:/, { includeHiddenElements: true });
/** The pages open so far, the one in front last, by their keys. */
export const pages = (): string[] =>
  drawn().map((one) => String(one.props.testID).slice(5));
/** The phone's own back: its button, or a finger from the edge. */
export const goBack = () =>
  fireEvent(drawn().at(-1)!, 'headerBackButtonClicked');

type Asked = jest.SpyInstance<void, Parameters<typeof Alert.alert>>;
/** Answers the question on the screen with one of its buttons. */
export async function answer(asked: Asked, button: string): Promise<void> {
  const [title, , buttons = []] = asked.mock.calls.at(-1) ?? [];
  const own = buttons.find((one) => one.text === button);
  if (!own) throw new Error(`No “${button}” under “${title}”`);
  await act(async () => own.onPress?.());
}
