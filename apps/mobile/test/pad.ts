import { act } from '@testing-library/react-native';
import { Dimensions, Platform } from 'react-native';

const before = Dimensions.get('window');
const size = (width: number, height: number, screen?: number[]) => {
  const window = { width, height, scale: 2, fontScale: 1 };
  const [w = width, h = height] = screen ?? [];
  Dimensions.set({ window, screen: { ...window, width: w, height: h } });
};
/** The app on an iPad from here on, lying down unless said otherwise; `screen` is given for a smaller window. */
export function onPad(width = 1210, height = 834, screen?: number[]): void {
  Object.defineProperty(Platform, 'isPad', {
    configurable: true,
    get: () => true,
  });
  size(width, height, screen);
}
/** The window is pulled to another width, or the iPad is turned, while the app is open. */
export const turn = (width: number, height = 834): Promise<void> =>
  act(async () => size(width, height));
export function offPad(): void {
  Object.defineProperty(Platform, 'isPad', {
    configurable: true,
    get: () => false,
  });
  size(before.width, before.height);
}
