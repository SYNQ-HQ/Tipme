import '~/native/boot';
import { render } from '@testing-library/react-native';
import { Chips } from '~/ui/parts';

let mockScale = 1;
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => ({ width: 390, height: 844, scale: 3, fontScale: mockScale }),
}));

async function sideways(fontScale: number) {
  mockScale = fontScale;
  const view = await render(
    <Chips
      fill
      label="By"
      options={[
        { id: 'week', label: 'Weeks' },
        { id: 'month', label: 'Months' },
      ]}
      value="week"
      onChange={() => {}}
    />,
  );
  return JSON.stringify(view.toJSON()).includes('"horizontal":true');
}

test('choices share the width, and slide once the words are too large to share it', async () => {
  expect(await sideways(1)).toBe(false);
  expect(await sideways(1.8)).toBe(true);
});
