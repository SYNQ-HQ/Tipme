import '~/native/boot';
import { act, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { open } from './open';

let mockLook = 'light';
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  default: () => mockLook,
}));
beforeEach(() => localStorage.clear());

type Drawn = {
  type: string;
  props?: Record<string, unknown>;
  children?: unknown[];
} | null;
const screens = (node: unknown): Drawn[] => {
  if (Array.isArray(node)) return node.flatMap(screens);
  const one = node as Drawn;
  if (!one || typeof one !== 'object') return [];
  return [
    ...(one.type === 'RNSScreen' ? [one] : []),
    ...(one.children ?? []).flatMap(screens),
  ];
};
const outermost = () =>
  screens(screen.toJSON())[0]?.props?.statusBarStyle as string | undefined;

// Where no page says a colour, the phone draws a white clock: on a light page nobody can read it.
test.each([
  ['light', 'dark'],
  ['dark', 'light'],
])(
  'in the %s look the clock is %s, and every page says so',
  async (look, ink) => {
    mockLook = look;
    await open('/dashboard');
    await screen.findAllByText(/Femi/);
    await waitFor(() => expect(outermost()).toBe(ink));
    await act(async () => router.push('/dashboard/withdraw'));
    await waitFor(() => expect(screen).toHavePathname('/dashboard/withdraw'));
    expect(outermost()).toBe(ink);
  },
);
