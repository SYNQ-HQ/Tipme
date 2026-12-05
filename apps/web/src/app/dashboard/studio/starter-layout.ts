/**
 * "Start with this layout" (addendum 2026-11-27-studio-creator-professional §7.6; plan Task 7):
 * Creator and Professional offer a Pro page with no blocks yet their starter blocks, new and empty,
 * appended in the style's order. The hints are placeholders the editor holds for this session,
 * keyed by the new headings' ids, and are never words on the page (ruling P5): TipMe never
 * publishes words the person didn't write. Plain TypeScript with no `@/` imports, so its unit test
 * runs in Node (test/studio-starter.test.mjs).
 *
 * Every kind here is one `newBlock` makes empty, the strict write schema accepts empty, and
 * `empty-block` lists until it is filled: text, gallery, quote, services and (a template's) events.
 * No video (its link can't be empty) and no photo (it needs an image), so the starter adds neither.
 * A template on its own style offers its own starter instead (templates design §9.2).
 */
import {
  STUDIO_TEMPLATES,
  TEMPLATE_COPY,
  starterHints as templateStarterHints,
  type StudioDocument,
  type StudioTemplate,
} from '@tipme/contracts';
import { newBlock } from './blocks-model.ts';
import { TEMPLATE_UI } from './template-model.ts';

export type StarterStyle = 'creator' | 'professional';

type Part =
  | { kind: 'heading'; hint?: string }
  | { kind: 'paragraph' | 'gallery' | 'quote' | 'services' | 'events' };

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
    STARTERS[style].flatMap((p) =>
      p.kind === 'heading' && p.hint ? [p.hint] : [],
    ),
  );

const isStarterStyle = (style: string): style is StarterStyle =>
  style === 'creator' || style === 'professional';

/**
 * The template whose starter the page gets (templates design §9.2; plan Task 7): the page's
 * template while the page is in that template's style, else none (the style's own starter).
 */
function shownTemplate(doc: StudioDocument): StudioTemplate | null {
  const template = doc.template ? STUDIO_TEMPLATES[doc.template] : undefined;
  return template && template.style === doc.style ? template : null;
}

/** A template's starter as parts, its hint ids as the words the editor shows (ruling P-7). */
const templateParts = (template: StudioTemplate): Part[] =>
  template.starter.map((part): Part => {
    if (part.kind === 'text' && part.variant === 'heading')
      return {
        kind: 'heading',
        ...(part.hint ? { hint: TEMPLATE_COPY.hint[part.hint] } : {}),
      };
    if (part.kind === 'text') return { kind: 'paragraph' };
    return { kind: part.kind };
  });

const partsFor = (doc: StudioDocument & { style: StarterStyle }) => {
  const template = shownTemplate(doc);
  return template ? templateParts(template) : STARTERS[doc.style];
};

/**
 * The offer's title and block count: "Add the Musician blocks" with a template on its own style,
 * else "Start with this layout" and the style's starter (ruling P-7).
 */
export function starterOffer(doc: StudioDocument): {
  title: string;
  count: number;
} {
  const template = shownTemplate(doc);
  if (template)
    return {
      title: TEMPLATE_UI.starter(TEMPLATE_COPY.name[template.id]),
      count: template.starter.length,
    };
  return {
    title: STARTER_TITLE,
    count: isStarterStyle(doc.style) ? starterSize(doc.style) : 0,
  };
}

/**
 * §9.2 "Hints after a reload": hints are never stored, so the editor derives the template's hints
 * from the blocks (contracts `starterHints`), as the words it shows, keyed by block id.
 */
export function derivedStarterHints(
  doc: StudioDocument,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(templateStarterHints(doc)).map(([id, hint]) => [
      id,
      TEMPLATE_COPY.hint[hint],
    ]),
  );
}

/** The offer shows only on Creator or Professional, with no blocks yet, on Pro (§7.6). */
export function starterOffered(
  doc: StudioDocument,
  plan: 'free' | 'pro',
): doc is StudioDocument & { style: StarterStyle } {
  return plan === 'pro' && doc.blocks.length === 0 && isStarterStyle(doc.style);
}

/**
 * The draft with the starter blocks appended (the shown template's, else the style's), and the
 * hints keyed by the new headings' ids; null unless the offer shows, so a second press (which sees the first one's blocks) adds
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
  const blocks = partsFor(doc).map((part) => {
    const id = newId(taken);
    taken.add(id);
    switch (part.kind) {
      case 'heading':
        if (part.hint) hints[id] = part.hint;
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
