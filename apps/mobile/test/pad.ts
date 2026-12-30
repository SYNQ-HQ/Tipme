import { act } from '@testing-library/react-native';
import { screen } from 'expo-router/testing-library';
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

/** Whether the bar with this name has the phone's own way back; undefined while there is no such bar. */
export function backOf(title: string | RegExp): boolean | undefined {
  const bars = screen.container.queryAll(
    ({ type, props }) =>
      (type as unknown) === 'RNSScreenStackHeaderConfig' &&
      (typeof title === 'string'
        ? props.title === title
        : title.test(String(props.title))),
  );
  const hides = bars.at(-1)?.props.hideBackButton as boolean | undefined;
  return hides === undefined ? undefined : !hides;
}
