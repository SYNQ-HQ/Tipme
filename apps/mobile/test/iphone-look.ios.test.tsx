import '~/native/boot';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { Row, SwitchRow } from '~/ui/parts';
import { Button } from '~/ui/press';
import { LOOKS, useTheme } from '~/ui/theme';
import { Txt, typeStyle } from '~/ui/type';

/** The iPhone's own look, as approved on the board (batches 20 to 26). */
let mockScheme: 'light' | 'dark' = 'light';
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({
  __esModule: true,
  default: () => mockScheme,
}));
beforeEach(() => {
  mockScheme = 'light';
});
const styleOf = (node: { props: Record<string, unknown> }) =>
  StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;

function Shown() {
  const t = useTheme();
  return <Text>{`${t.look} ${t.ground} ${t.card} ${t.ink}`}</Text>;
}
test('the phone decides between light and dark, whatever look the website was given', async () => {
  localStorage.setItem('tm-dash-look', 'purple');
  const first = await render(<Shown />);
  expect(first.getByText('light #f2f2f7 #ffffff #000000')).toBeTruthy();
  await first.unmount();
  mockScheme = 'dark';
  await render(<Shown />);
  expect(screen.getByText('dark #000000 #1c1c1e #ffffff')).toBeTruthy();
});

const light = (hex: string) => {
  const [r = 0, g = 0, b = 0] = [1, 3, 5]
    .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [hi = 0, lo = 0] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
test.each(['light', 'dark'] as const)(
  'every word can be read in %s',
  (look) => {
    const c = LOOKS[look];
    for (const ink of [c.ink, c.cardQuiet, c.link, c.bad, c.good])
      for (const on of [c.card, c.raised])
        expect(contrast(ink, on)).toBeGreaterThanOrEqual(4.5);
    for (const ink of [c.ink, c.cardQuiet, c.link])
      expect(contrast(ink, c.ground)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(c.mainInk, c.main)).toBeGreaterThanOrEqual(4.5);
  },
);

test('words are in the phone’s own letters, at Apple’s sizes, and grow as Apple’s do', async () => {
  expect(typeStyle('body')).toMatchObject({ fontSize: 17, lineHeight: 22 });
  expect(typeStyle('title')).toMatchObject({ fontSize: 34, lineHeight: 41 });
  expect(typeStyle('small')).toMatchObject({ fontSize: 15, lineHeight: 20 });
  expect(typeStyle('tiny')).toMatchObject({ fontSize: 13, lineHeight: 18 });
  for (const kind of ['body', 'title', 'button', 'label'] as const)
    expect(typeStyle(kind).fontFamily).toBeUndefined();
  await render(<Txt kind="title">Tips</Txt>);
  expect(screen.getByText('Tips').props.dynamicTypeRamp).toBe('largeTitle');
});
test('what people wrote is in Manrope', () => {
  expect(typeStyle('note').fontFamily).toMatch(/Manrope/);
});

test('the one main button is purple, and the rest are quiet', async () => {
  await render(
    <>
      <Button label="Continue" kind="black" full />
      <Button label="Not now" kind="quiet" full />
    </>,
  );
  const drawn = (name: string) =>
    styleOf(screen.getByRole('button', { name }).children[0] as never);
  expect(drawn('Continue')).toMatchObject({
    backgroundColor: '#7a32f9',
    minHeight: 50,
  });
  expect(drawn('Not now').backgroundColor).toBe('#7878801f');
});
test('a row lights up under the finger and does not shrink', async () => {
  await render(<Row title="Bank account" onPress={() => undefined} />);
  const row = screen.getByRole('button', { name: /Bank account/ });
  await fireEvent(row, 'pressIn');
  const lit = styleOf(row.children[0] as never);
  expect(lit.backgroundColor).toBe('#7878801f');
  expect(lit.transform).toBeUndefined();
});
test('a switch is the phone’s own', async () => {
  const turned = jest.fn();
  await render(<SwitchRow label="Tips" value={false} onChange={turned} />);
  const own = screen.getByRole('switch', { name: 'Tips' });
  await fireEvent(own, 'valueChange', true);
  expect(turned).toHaveBeenCalledWith(true);
});

test('words given no colour can be read in the dark, and words inside others keep theirs', async () => {
  mockScheme = 'dark';
  await render(
    <>
      <Txt>Adaeze Okon</Txt>
      <Txt color="#ff0000">
        <Txt>inside</Txt>
      </Txt>
    </>,
  );
  expect(styleOf(screen.getByText('Adaeze Okon')).color).toBe('#ffffff');
  expect(styleOf(screen.getByText('inside')).color).toBeUndefined();
});
