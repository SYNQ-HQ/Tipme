import { renderRouter, screen } from 'expo-router/testing-library';
import { setDemo } from '~/demo/mode';

/** Opens the app in the demo at one of its addresses, as a phone does with a link. */
export async function open(path: string) {
  setDemo(true);
  await renderRouter('./src/app', { initialUrl: path });
  return screen;
}

/** Every word on the screen, in order. */
export function wordsOn({ toJSON }: { toJSON: typeof screen.toJSON }): string {
  const read = (node: unknown): string[] => {
    if (typeof node === 'string') return [node];
    if (Array.isArray(node)) return node.flatMap(read);
    return read((node as { children?: unknown[] } | null)?.children ?? []);
  };
  return read(toJSON() as never).join(' ');
}
