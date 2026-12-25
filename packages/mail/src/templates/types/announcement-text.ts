import type { Block, Span } from '../layout.js';

/*
 * What staff type in an announcement's text box, as blocks. The plain letter takes paragraphs,
 * **bold** and "- " bullets (14 Nov 2026). The designed templates (owner-approved, 25 Dec 2026) also
 * take "## Heading", "1. Step", and one piece a line: "[card] label | big text | line",
 * "[number] value | label", "[picture] home-present". packages/contracts refuses broken ones.
 *
 * {name} and {number} are put in after the text is read, so a person's name is only ever words: it
 * can't start a list, close a bold run or split a card.
 */

/** Who the email is for: their page's name, if they have a page, and their sign-up number. */
export interface AnnouncementPerson {
  name?: string | null | undefined;
  number?: number | null | undefined;
}

/** The pictures, served from apps/web/public. Sent emails keep asking for them: never delete one. */
export const ANNOUNCEMENT_PICTURE_FILES = {
  'heart-present': {
    path: '/email/heart-present.jpg',
    width: 1200,
    height: 800,
    alt: 'TipMe’s furry purple heart, in a Christmas hat, popping out of a present',
  },
  'home-present': {
    path: '/email/home-present.png',
    width: 1200,
    height: 760,
    alt: 'An example of the new TipMe Home screen, half out of its box: coming in 2027',
  },
} as const;
export type AnnouncementPictureKey = keyof typeof ANNOUNCEMENT_PICTURE_FILES;

const BULLET = /^\s*[-•*]\s+/;
const HEADING = /^##\s+(.+)$/;
const STEP = /^(\d{1,2})[.)]\s+(.+)$/;
const PIECE = /^\[(card|number|picture)\]\s*(.*)$/i;

const NAME = String.raw`(?:\*\*\{name\}\*\*|\{name\})`;
const NAME_FIRST = new RegExp(String.raw`^${NAME},?[ \t]*(\S?)`, 'gm');
const NAME_AFTER = new RegExp(String.raw`,?[ \t]*${NAME}`, 'g');

const nameOf = (person: AnnouncementPerson) =>
  person.name?.replace(/\s+/g, ' ').trim() || null;

/** With no name to use, takes {name} out with the comma that goes with it: "Merry Christmas." */
const withoutName = (text: string, person: AnnouncementPerson) =>
  nameOf(person)
    ? text
    : text
        .replace(NAME_FIRST, (_, next: string) => next.toUpperCase())
        .replace(NAME_AFTER, '');

/** Puts the person in. One pass, so a name that looks like a mark stays as typed. */
const filled = (text: string, person: AnnouncementPerson) =>
  text.replace(/\{(name|number)\}(\.?)/g, (_, mark: string, stop: string) => {
    const value =
      mark === 'name' ? (nameOf(person) ?? '') : String(person.number ?? '');
    // "Kola Jr." already ends the sentence.
    return /[.!?]$/.test(value) ? value : value + stop;
  });

/** A line of words outside the text box (the heading) with the person in it. */
export const personWords = (text: string, person: AnnouncementPerson) =>
  filled(withoutName(text, person), person);

/** `**bold**` pairs; an unclosed `**` stays as typed. */
function spansOf(text: string): Span[] {
  const spans: Span[] = [];
  const parts = text.split('**');
  // An even count of parts means one `**` is unpaired: it goes back into the last plain run.
  const paired = parts.length % 2 === 1 ? parts : parts.slice(0, -1);
  paired.forEach((part, i) => {
    if (part) spans.push({ text: part, bold: i % 2 === 1 });
  });
  if (paired !== parts) {
    const rest = `**${parts[parts.length - 1]}`;
    const last = spans[spans.length - 1];
    if (last && !last.bold) last.text += rest;
    else spans.push({ text: rest, bold: false });
  }
  // Neighbouring plain runs (an empty bold between them) read as one.
  return spans.reduce<Span[]>((joined, span) => {
    const last = joined[joined.length - 1];
    if (last && !last.bold && !span.bold) last.text += span.text;
    else joined.push({ ...span });
    return joined;
  }, []);
}

/**
 * The body as blocks: a blank line ends a paragraph, lines starting "- " (or "•") are bullets, and
 * other lines in a paragraph join with a space.
 */
export function announcementBlocks(body: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (paragraph.length > 0)
      blocks.push({ kind: 'rich', spans: spansOf(paragraph.join(' ')) });
    if (bullets.length > 0)
      blocks.push({ kind: 'bullets', items: bullets.map(spansOf) });
    paragraph = [];
    bullets = [];
  };
  for (const raw of body.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) {
      flush();
      continue;
    }
    if (BULLET.test(raw)) {
      if (paragraph.length > 0) flush();
      bullets.push(line.replace(BULLET, '').trim());
    } else {
      if (bullets.length > 0) flush();
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}

/** The plain letter's blocks, with the person's name and number put in. */
export function plainBlocks(text: string, person: AnnouncementPerson): Block[] {
  return fillBlocks(announcementBlocks(withoutName(text, person)), person);
}

/** The designed templates' blocks. A single line break inside a paragraph is kept. */
export function greetingBlocks(
  text: string,
  person: AnnouncementPerson,
): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const endParagraph = () => {
    if (paragraph.length > 0)
      blocks.push({ kind: 'rich', spans: spansOf(paragraph.join('\n')) });
    paragraph = [];
  };
  /** The list this line carries on, or a new one; a blank line starts a new list. */
  const open: { list: Block | null } = { list: null };
  const inList = <K extends 'bullets' | 'stats' | 'steps'>(
    kind: K,
    fresh: Extract<Block, { kind: K }>,
  ): Extract<Block, { kind: K }> => {
    endParagraph();
    if (open.list?.kind === kind)
      return open.list as Extract<Block, { kind: K }>;
    open.list = fresh;
    blocks.push(fresh);
    return fresh;
  };

  for (const raw of withoutName(text, person)
    .replace(/\r\n?/g, '\n')
    .split('\n')) {
    const line = raw.trim();
    const step = STEP.exec(line);
    const piece = PIECE.exec(line);
    const heading = HEADING.exec(line);
    if (!line) {
      endParagraph();
      // Steps may have blank lines between them: only "1." starts another list.
      if (open.list?.kind !== 'steps') open.list = null;
    } else if (step) {
      if (Number(step[1]) === 1) open.list = null;
      inList('steps', { kind: 'steps', items: [] }).items.push(
        // The numbered dots take plain words: bold marks go, their words stay.
        spansOf(step[2]!)
          .map((span) => span.text)
          .join(''),
      );
    } else if (BULLET.test(raw)) {
      inList('bullets', { kind: 'bullets', items: [] }).items.push(
        spansOf(line.replace(BULLET, '').trim()),
      );
    } else if (piece?.[1]?.toLowerCase() === 'number') {
      const [value = '', label = ''] = partsOf(piece[2]!);
      inList('stats', { kind: 'stats', items: [] }).items.push({
        // "10% → 5%" stays on one line, however narrow the phone.
        value: value.replace(/ /g, '\u00a0'),
        label,
      });
    } else if (piece || heading) {
      endParagraph();
      open.list = null;
      if (heading) blocks.push({ kind: 'heading', text: heading[1]! });
      else if (piece![1]!.toLowerCase() === 'card') {
        const [label = '', value = '', words] = partsOf(piece![2]!);
        blocks.push({ kind: 'card', label, value, text: words ?? '' });
      } else {
        const file = pictureFile(piece![2]!.trim());
        if (file) blocks.push({ kind: 'picture', ...file });
      }
    } else {
      open.list = null;
      paragraph.push(line);
    }
  }
  endParagraph();
  return fillBlocks(blocks, person);
}

const partsOf = (rest: string) => rest.split('|').map((part) => part.trim());

export const pictureFile = (key: string | undefined) =>
  key !== undefined && key in ANNOUNCEMENT_PICTURE_FILES
    ? ANNOUNCEMENT_PICTURE_FILES[key as AnnouncementPictureKey]
    : null;

function fillBlocks(blocks: Block[], person: AnnouncementPerson): Block[] {
  const put = (text: string) => filled(text, person);
  const spans = (all: Span[]) =>
    all.map((span) => ({ ...span, text: put(span.text) }));
  return blocks.map((block): Block => {
    switch (block.kind) {
      case 'rich':
        return { ...block, spans: spans(block.spans) };
      case 'bullets':
        return { ...block, items: block.items.map(spans) };
      case 'steps':
        return { ...block, items: block.items.map(put) };
      case 'heading':
        return { ...block, text: put(block.text) };
      case 'card':
        return {
          ...block,
          label: put(block.label),
          value: put(block.value),
          text: put(block.text),
        };
      case 'stats':
        return {
          ...block,
          items: block.items.map((item) => ({
            value: put(item.value),
            label: put(item.label),
          })),
        };
      default:
        return block;
    }
  });
}
