import '~/native/boot';
import { Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

/**
 * Rows are given the height of the tallest, which moves them by part of a pixel, and the phone rounds that: the
 * same row is a pixel taller, then not, then taller again. The list may not follow it, or it is never done.
 */
test('a row that is a pixel taller or not is no new height', async () => {
  // Loaded on the pretend clock: what drags rows sets itself up a moment later, on a real phone only.
  jest.useFakeTimers();
  const { Order } =
    jest.requireActual<typeof import('~/page/order')>('~/page/order');
  let drawn = 0;
  await render(
    <Order
      items={['Welfare', 'Building']}
      keyOf={(one) => one}
      onMove={() => Promise.resolve(true)}
    >
      {(one) => {
        drawn += 1;
        return <Text>{one}</Text>;
      }}
    </Order>,
  );
  const tall = (height: number) =>
    fireEvent(screen.getByText('Welfare'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 300, height } },
    });
  await tall(72);
  const settled = drawn;
  for (const height of [72.38, 72, 72.38, 72]) await tall(height);
  expect(drawn).toBe(settled);
  // A name that needs a second line is.
  await tall(92);
  expect(drawn).toBeGreaterThan(settled);
});
