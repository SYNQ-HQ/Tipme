import { renderRouter, screen } from 'expo-router/testing-library';
import { setDemo } from '~/demo/mode';

/** Opens the app in the demo at one of its addresses, as a phone does with a link. */
export async function open(path: string) {
  setDemo(true);
  await renderRouter('./src/app', { initialUrl: path });
  return screen;
}

/** Every word on the screen, in order: the screens under it, which nobody sees, don't count. */
export function wordsOn({ toJSON }: { toJSON: typeof screen.toJSON }): string {
  const read = (node: unknown): string[] => {
    if (typeof node === 'string') return [node];
    if (Array.isArray(node)) return node.flatMap(read);
    const one = node as {
      type?: string;
      props?: Record<string, unknown>;
      children?: unknown[];
    } | null;
    if (one?.type === 'RNSScreen' && one.props?.['aria-hidden']) return [];
    return read(one?.children ?? []);
  };
  return read(toJSON() as never).join(' ');
}
