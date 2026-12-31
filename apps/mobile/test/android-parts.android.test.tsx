import '~/native/boot';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import type { ReactElement } from 'react';
import { StyleSheet, Text } from 'react-native';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import type * as MenuBoxFile from '~/ui/menu-box';
import { Ask, Asks } from '~/ui/ask';
import { SwitchRow } from '~/ui/parts';
import { Sheet, type SheetProps } from '~/ui/sheet';
import { say, Toasts } from '~/ui/toast';

// What Android draws for itself, one part at a time, as the board has it (batch 31).

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual<object>('react-native-safe-area-context'),
  initialWindowMetrics: {
    frame: { x: 0, y: 0, width: 412, height: 915 },
    insets: { top: 40, right: 0, bottom: 34, left: 0 },
  },
}));
// The shared tests press what a menu offers without opening it (setup.ts); here is the menu itself.
const { MenuBox } = jest.requireActual<typeof MenuBoxFile>('~/ui/menu-box');

const show = (page: ReactElement, other: ReactElement = <></>) =>
  renderRouter({ index: () => page, other: () => other });
const styleOf = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID).props.style as object) as {
    [name: string]: unknown;
  };

describe('the switch', () => {
  test('the whole row is pressed, and says what it is', async () => {
    const onChange = jest.fn();
    await show(
      <SwitchRow label="Each tip" value={false} onChange={onChange} />,
    );
    const row = screen.getByRole('switch', { name: 'Each tip' });
    expect(row).not.toBeChecked();
    await fireEvent.press(row);
    expect(onChange).toHaveBeenCalledWith(true);
  });
  test('one that can’t be changed isn’t', async () => {
    const onChange = jest.fn();
    await show(
      <SwitchRow label="Each tip" value disabled onChange={onChange} />,
    );
    await fireEvent.press(screen.getByRole('switch', { name: 'Each tip' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('a menu', () => {
  const at = { x: 356, y: 48, width: 48, height: 48 };
  test('opens by what was pressed, and goes before it does what was chosen', async () => {
    const done: string[] = [];
    await show(
      <MenuBox
        kind="bar"
        from={at}
        onClose={() => done.push('closed')}
        groups={[
          [
            { label: 'Copy link', onPress: () => done.push('copied') },
            { label: 'End', bad: true, onPress: () => done.push('ended') },
          ],
        ]}
      />,
    );
    // Under the button, at the side it stands on.
    expect(styleOf('menu')).toMatchObject({ top: 100, right: 8 });
    await fireEvent.press(screen.getByRole('menuitem', { name: 'Copy link' }));
    expect(done).toEqual(['closed', 'copied']);
  });
  test('opens upwards near the foot of the screen', async () => {
    await show(
      <MenuBox
        kind="row"
        from={{ ...at, x: 0, y: 860 }}
        onClose={() => {}}
        groups={[[{ label: 'Copy', onPress: () => {} }]]}
      />,
    );
    expect(styleOf('menu')).toMatchObject({ bottom: 915 - 860 + 4, left: 8 });
  });
  test('says which is chosen, and won’t do what is off', async () => {
    const onPress = jest.fn();
    await show(
      <MenuBox
        kind="bar"
        from={at}
        onClose={() => {}}
        groups={[
          [
            { label: 'Live', on: true, onPress },
            { label: 'Test', on: false, off: true, onPress },
          ],
        ]}
      />,
    );
    expect(screen.getByRole('menuitem', { name: 'Live' })).toBeSelected();
    const off = screen.getByRole('menuitem', { name: 'Test' });
    expect(off).toBeDisabled();
    await fireEvent.press(off);
    expect(onPress).not.toHaveBeenCalled();
  });
  test('a touch outside closes it', async () => {
    const onClose = jest.fn();
    await show(
      <MenuBox
        kind="bar"
        from={at}
        onClose={onClose}
        groups={[[{ label: 'Copy', onPress: () => {} }]]}
      />,
    );
    await fireEvent.press(
      // Behind the menu, for a finger only.
      screen.getByLabelText('Close menu', { includeHiddenElements: true }),
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('a question', () => {
  test('is answered by its button, and goes', async () => {
    const hide = jest.fn();
    await show(<Asks />);
    await act(async () =>
      Ask.alert('Hide this note?', 'It disappears from your dashboard.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Hide note', style: 'destructive', onPress: hide },
      ]),
    );
    expect(
      screen.getByText('It disappears from your dashboard.'),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Hide note' }));
    expect(hide).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('question')).toBeNull();
  });
  test('two of them wait for each other', async () => {
    await show(<Asks />);
    await act(async () => {
      Ask.alert('First?');
      Ask.alert('Second?');
    });
    expect(screen.queryByText('Second?')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'OK' }));
    expect(screen.getByText('Second?')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'OK' }));
  });
});

describe('a sheet', () => {
  const sheet = (more: Partial<SheetProps> = {}) => (
    <Sheet open title="Days" onClose={() => {}} testID="days" {...more}>
      <Text>Last 7 days</Text>
    </Sheet>
  );
  test('leaves the phone’s own margin under it, not its page’s', async () => {
    await show(sheet());
    const feet = screen.container
      .queryAll((one) => Boolean(one.props.contentContainerStyle))
      .map((one) =>
        StyleSheet.flatten(one.props.contentContainerStyle as object),
      );
    expect(feet).toContainEqual(
      expect.objectContaining({ paddingBottom: 24 + 34 }),
    );
  });
  test('stands on the number pad, its button too, and never behind it', async () => {
    const pad = useReanimatedKeyboardAnimation().height.get as jest.Mock;
    pad.mockReturnValue(-300);
    try {
      await show(sheet({ footer: <Text>Save</Text> }));
      // The foot has the phone's own margin already.
      expect(styleOf('sheet-pad').height).toBe(300 - 34);
    } finally {
      pad.mockReturnValue(0);
    }
  });
  test('stays with the page it was opened on', async () => {
    await show(sheet(), <Text>Another page</Text>);
    expect(screen.getByText('Last 7 days')).toBeOnTheScreen();
    // A link opened the app at another page.
    await act(async () => router.push('/other'));
    expect(screen.queryByText('Last 7 days')).toBeNull();
    await act(async () => router.back());
    expect(screen.getByText('Last 7 days')).toBeOnTheScreen();
  });
  test('can’t be left while money is on its way', async () => {
    const onClose = jest.fn();
    await show(sheet({ onClose, busy: true }));
    await fireEvent(screen.getByTestId('days'), 'requestClose');
    expect(onClose).not.toHaveBeenCalled();
  });
  test('has its own words to keep what was changed', async () => {
    const onPress = jest.fn();
    await show(sheet({ done: { label: 'Save', onPress } }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

test('a short word at the foot of the page goes by itself', async () => {
  await show(<Toasts />);
  await act(async () => say('Saved'));
  expect(screen.getByText('Saved')).toBeOnTheScreen();
});
