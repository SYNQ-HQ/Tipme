import { act, fireEvent } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
import { Platform } from 'react-native';

/** Types into the field a page is searched with: an iPhone's is in the phone's own bar, Android's is drawn. */
export async function typeSearch(text: string): Promise<void> {
  if (Platform.OS === 'android') {
    const fields = await screen.findAllByRole('search');
    return fireEvent.changeText(fields.at(-1)!, text);
  }
  const [field] = screen.container.queryAll(
    (one) => (one.type as unknown) === 'RNSSearchBar',
  );
  if (!field) throw new Error('No search field in the phone’s bar');
  await fireEvent(field, 'changeText', { nativeEvent: { text } });
}

const pickers = (testID?: string) =>
  screen.container.queryAll(
    (one) =>
      (one.type as unknown) === 'DatePicked' &&
      (testID === undefined || one.props.testID === testID),
  );
/** The days and times that can be picked here, by the names tests have for them. */
export const dates = (): string[] =>
  Platform.OS === 'android'
    ? screen
        .queryAllByTestId(/^(from|to|event-date|event-time)$/)
        .map((one) => String(one.props.testID))
    : pickers().map((one) => String(one.props.testID));
/** Picks a day or a time: on Android its row opens the calendar first. */
export async function pickDate(testID: string, at: Date): Promise<void> {
  if (Platform.OS === 'android')
    await fireEvent.press(screen.getByTestId(testID));
  const [own] = Platform.OS === 'android' ? pickers() : pickers(testID);
  if (!own) throw new Error(`Nothing to pick “${testID}” with`);
  await act(async () =>
    (own.props.onValueChange as (event: object, at: Date) => void)({}, at),
  );
}
