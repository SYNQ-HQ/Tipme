/**
 * "Start with this layout" (addendum 2026-11-27-studio-creator-professional §7.6; plan Task 7):
 * Creator and Professional offer a Pro page with no blocks yet their starter blocks, new and empty,
 * appended in the style's order. The hints are placeholders the editor holds for this session,
 * keyed by the new headings' ids, and are never words on the page (ruling P5): TipMe never
 * publishes words the person didn't write. Plain TypeScript with no `@/` imports, so its unit test
 * runs in Node (test/studio-starter.test.mjs).
 *
 * Every kind here is one `newBlock` makes empty, the strict write schema accepts empty, and
 * `empty-block` lists until it is filled: text, gallery, quote and services. No video (its link
 * can't be empty) and no photo (it needs an image), so the starter adds no photo and no video.
 */
import type { StudioDocument } from '@tipme/contracts';
import { newBlock } from './blocks-model.ts';

export type StarterStyle = 'creator' | 'professional';

type Part =
  | { kind: 'heading'; hint: string }
  | { kind: 'paragraph' | 'gallery' | 'quote' | 'services' };

/** Each style's starter, in order (§7.6). */
const STARTERS: Record<StarterStyle, readonly Part[]> = {
  creator: [
    { kind: 'heading', hint: 'e.g. My work' },
    { kind: 'gallery' },
    { kind: 'heading', hint: 'e.g. About me' },
    { kind: 'paragraph' },
    { kind: 'quote' },
  ],
  professional: [
    { kind: 'heading', hint: 'e.g. About me' },
    { kind: 'paragraph' },
    { kind: 'heading', hint: 'e.g. My portfolio' },
    { kind: 'gallery' },
    { kind: 'heading', hint: 'e.g. Work with me' },
    { kind: 'services' },
  ],
};

export const STARTER_TITLE = 'Start with this layout';
export const starterLine = (n: number) =>
  `Adds ${n} empty blocks you can fill in or remove. Nothing on your page moves.`;
export const STARTER_DISMISS = 'No thanks';
/** The undo step's words: the button reads "Undo: starter layout added". */
export const STARTER_UNDO_LABEL = 'starter layout added';

/** How many blocks the style's starter adds. */
export const starterSize = (style: StarterStyle) => STARTERS[style].length;

/** Every hint, Creator's then Professional's (for the copy test). */
export const starterHintList = (): string[] =>
  (['creator', 'professional'] as const).flatMap((style) =>
    STARTERS[style].flatMap((p) => (p.kind === 'heading' ? [p.hint] : [])),
  );

const isStarterStyle = (style: string): style is StarterStyle =>
  style === 'creator' || style === 'professional';

/** The offer shows only on Creator or Professional, with no blocks yet, on Pro (§7.6). */
export function starterOffered(
  doc: StudioDocument,
  plan: 'free' | 'pro',
): doc is StudioDocument & { style: StarterStyle } {
  return plan === 'pro' && doc.blocks.length === 0 && isStarterStyle(doc.style);
}

/**
 * The draft with the style's starter blocks appended, and the hints keyed by the new headings'
 * ids; null unless the offer shows, so a second press (which sees the first one's blocks) adds
 * nothing. `newId` is told every id taken so far, the page's and the starter's.
 */
export function withStarter(
  doc: StudioDocument,
  plan: 'free' | 'pro',
  newId: (taken: ReadonlySet<string>) => string,
): { doc: StudioDocument; hints: Record<string, string> } | null {
  if (!starterOffered(doc, plan)) return null;
  const taken = new Set(doc.blocks.map((b) => b.id));
  const hints: Record<string, string> = {};
  const blocks = STARTERS[doc.style].map((part) => {
    const id = newId(taken);
    taken.add(id);
    switch (part.kind) {
      case 'heading':
        hints[id] = part.hint;
        return {
          id,
          kind: 'text' as const,
          variant: 'heading' as const,
          text: '',
        };
      case 'paragraph':
        return newBlock('text', id);
      default:
        return newBlock(part.kind, id);
    }
  });
  return { doc: { ...doc, blocks: [...doc.blocks, ...blocks] }, hints };
}
