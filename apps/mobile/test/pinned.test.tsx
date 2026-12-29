import '~/native/boot';
import { render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PinnedCode } from '~/qr/pinned';

type Node = {
  props: { style?: unknown };
  children: (Node | string)[] | null;
} | null;

// A button is only as wide as what is in it unless its parent stretches it. The small code was asked to be
// "all of" a button that had no width of its own, and came out wider than the phone (29 Dec 2026).
test('the small code at the top is stretched between the phone’s edges, never sized by itself', async () => {
  const model = {
    design: null,
    art: { ready: false, error: null },
    finding: true,
    previewing: false,
    style: { name: 'Purple' },
    label: 'www.usetipme.xyz/@adaeze',
    profile: { handle: 'adaeze' },
  };
  const { toJSON } = await render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 402, height: 874 },
        insets: { top: 62, left: 0, right: 0, bottom: 34 },
      }}
    >
      <PinnedCode
        model={model as never}
        card={{ card: '#ffffff', text: '#0b0b0b' }}
        onPress={() => undefined}
      />
    </SafeAreaProvider>,
  );
  const chain: Record<string, unknown>[] = [];
  let node = toJSON() as unknown as Node;
  while (node && typeof node !== 'string') {
    const style = (StyleSheet.flatten(node.props.style as never) ??
      {}) as Record<string, unknown>;
    chain.push(style);
    if (style.flexDirection === 'row') break;
    node = (node.children?.[0] ?? null) as Node;
  }
  const row = chain.pop();
  // From the piece that stands over the page inwards.
  chain.splice(
    0,
    chain.findIndex((style) => style.position === 'absolute'),
  );
  expect(row?.flexDirection).toBe('row');
  expect(row?.width).toBeUndefined();
  for (const parent of chain) expect(parent.alignItems).toBeUndefined();
  expect(chain[0]).toMatchObject({ position: 'absolute', left: 10, right: 10 });
});
