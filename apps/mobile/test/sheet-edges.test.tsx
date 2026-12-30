import '~/native/boot';
import { fireEvent } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';
import { open } from './open';

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual<object>('react-native-safe-area-context'),
  initialWindowMetrics: {
    frame: { x: 0, y: 0, width: 402, height: 874 },
    insets: { top: 62, right: 0, bottom: 34, left: 0 },
  },
}));

// The iPhone's sheet is the phone's own, and minds its own edges.
const onAndroid = Platform.OS === 'ios' ? test.skip : test;
// A page of the bottom bar is told the bar is part of its bottom edge; a sheet covers the bar.
onAndroid(
  'a sheet leaves the phone’s own margin under it, not its page’s',
  async () => {
    const screen = await open('/dashboard/more');
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Sign out' }),
    );
    await screen.findByText('Your page stays live and tips still reach you.');
    const margins: unknown[] = [];
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      const it = node as {
        props?: { contentContainerStyle?: object };
        children?: unknown[];
      } | null;
      if (it?.props?.contentContainerStyle)
        margins.push(
          StyleSheet.flatten(it.props.contentContainerStyle as never as object),
        );
      walk(it?.children ?? []);
    };
    walk(screen.toJSON());
    expect(margins).toContainEqual(
      expect.objectContaining({ paddingBottom: 60 }),
    );
  },
);
