import '~/native/boot';
import { StyleSheet, type ViewStyle } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { AskCard } from '~/home/ask-card';

type Node = { parent: Node | null; props: { style?: unknown } };
const style = (node: Node) =>
  StyleSheet.flatten(node.props.style as ViewStyle) ?? {};
/** Everything between a button and the row that keeps it at the end; null when there is no such row. */
function around(label: string) {
  const has = (node: Node) =>
    style(node).flexDirection === 'row' &&
    style(node).justifyContent === 'flex-end';
  const between: Node[] = [];
  let node = screen.getByRole('button', { name: label }) as unknown as Node;
  while (!has(node)) {
    between.push(node);
    if (!node.parent) return null;
    node = node.parent;
  }
  return between;
}

// The board, batch 42: a small "Not now" and a small button at the card's end, as Android's own cards have them.
// Each half of the card, "Make a code" broke onto two lines (the practice phone, 1 January 2027).
test('the two answers stand at the card’s end, each as wide as its words', async () => {
  await render(
    <AskCard
      testID="one"
      icon="qr"
      title="You were tipped on 21 of the last 30 days"
      body="Your first one is free."
      yes={{ label: 'Make a code', onPress: () => undefined }}
      onNotNow={() => undefined}
    />,
  );
  for (const label of ['Not now', 'Make a code']) {
    const between = around(label);
    expect(between).not.toBeNull();
    for (const one of between ?? []) {
      expect(style(one).flex).toBeUndefined();
      expect(style(one).alignSelf).not.toBe('stretch');
    }
    expect(
      style(screen.getByRole('button', { name: label }) as unknown as Node)
        .minHeight,
    ).toBeGreaterThanOrEqual(48);
  }
});
