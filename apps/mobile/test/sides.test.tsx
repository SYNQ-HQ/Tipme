import '~/native/boot';
import { Platform, StyleSheet } from 'react-native';
import { open } from './open';

// The foldable iPhone's outer screen has its clock and the bottom bar down the right-hand side.
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual<object>('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, right: 84, bottom: 21, left: 0 }),
}));

test.each(['/dashboard/help', '/dashboard/tips'])(
  '%s keeps clear of what stands at the side',
  async (path) => {
    const screen = await open(path);
    // A step of a flow has a box around it; it is that which keeps clear.
    if (Platform.OS === 'ios' && path !== '/dashboard/help') {
      const scroll = screen.container
        .queryAll(
          (one) => one.type === 'RCTScrollView' && !one.props.horizontal,
        )
        .at(-1)!;
      expect(
        StyleSheet.flatten(scroll.props.contentContainerStyle as object),
      ).toMatchObject({ paddingRight: 100, paddingLeft: 16 });
      return;
    }
    const page = (await screen.findAllByTestId('page')).at(-1)!;
    expect(StyleSheet.flatten(page.props.style)).toMatchObject({
      paddingRight: 84,
      paddingLeft: 0,
    });
  },
);
