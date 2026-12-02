/**
 * The careers pages' own small Markdown (ruling CM-1, 1 Dec 2026: no new dependency; the owner
 * needs only these). Supported: `##`/`###` headings, paragraphs, hard line breaks (two spaces or a
 * backslash at a line's end), `**bold**`, `*italic*`, `- `/`* ` bullets, `1. ` numbered lists,
 * `[text](url)` links to https:, mailto: or a site path, and pipe tables with a header row.
 * Everything else stays the plain text it is: the result is data that the page renders as React
 * elements, so nothing here ever becomes raw HTML. Kept free of imports so a plain node test can
 * load it.
 */

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'link'; href: string; children: Inline[] }
  | { type: 'br' };

export type Block =
  | { type: 'heading'; level: 2 | 3; text: Inline[]; line: number }
  | { type: 'paragraph'; text: Inline[]; line: number }
  | { type: 'list'; ordered: boolean; items: Inline[][]; line: number }
  | {
      type: 'table';
      head: Inline[][];
      /** How many cells the row of dashes under the header has. */
      dividerCells: number;
      rows: { cells: Inline[][]; line: number }[];
      line: number;
    };

/**
 * A link's address when it is one the page may use: https:, mailto:, or a path on this site
 * (`/…`, but not `//host` or `/\host`, which browsers read as another site). Otherwise undefined.
 */
export function safeHref(url: string): string | undefined {
  // No spaces or control characters anywhere: they hide schemes from simple checks.
  if (!url || /[\s\u0000-\u001f\u007f\\]/.test(url)) return undefined;
  if (/^https:\/\/[^/?#]+/i.test(url)) return url;
  if (/^mailto:[^@]+@[^@]+$/i.test(url)) return url;
  if (/^\/(?![/])/.test(url)) return url;
  return undefined;
}

const PUNCTUATION = /[!-/:-@[-`{-~]/;
const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c);

/**
 * Where the run of `marker` that closes one opened just before `from` is, or -1. A closer is not
 * preceded by a space; looking for a single star skips a whole **bold** inside it.
 */
function closer(text: string, from: number, marker: '*' | '**'): number {
  for (let i = from; i < text.length; i++) {
    if (text[i] === '\\') {
      i++;
      continue;
    }
    if (text[i] !== '*') continue;
    if (marker === '*' && text.startsWith('**', i) && !isSpace(text[i + 2])) {
      const inner = closer(text, i + 2, '**');
      if (inner !== -1) {
        i = inner + 1;
        continue;
      }
    }
    if (text.startsWith(marker, i) && !isSpace(text[i - 1])) return i;
  }
  return -1;
}

/** One line of text (soft breaks are spaces, hard breaks are "\n") into inline pieces. */
export function parseInline(text: string, inLink = false): Inline[] {
  const out: Inline[] = [];
  let buffer = '';
  const flush = () => {
    if (buffer) out.push({ type: 'text', text: buffer });
    buffer = '';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '\\' && i + 1 < text.length && PUNCTUATION.test(text[i + 1]!)) {
      buffer += text[++i];
      continue;
    }
    if (c === '\n') {
      flush();
      out.push({ type: 'br' });
      continue;
    }
    if (c === '*') {
      const marker = text.startsWith('**', i) ? '**' : '*';
      const start = i + marker.length;
      const end = isSpace(text[start]) ? -1 : closer(text, start, marker);
      if (end > start) {
        flush();
        out.push({
          type: marker === '**' ? 'strong' : 'em',
          children: parseInline(text.slice(start, end), inLink),
        });
        i = end + marker.length - 1;
        continue;
      }
      buffer += marker;
      i += marker.length - 1;
      continue;
    }
    // An image (![alt](src)) is not supported: it stays the text it is, link and all.
    if (c === '!' && text[i + 1] === '[') {
      const m = /^!\[[^\]]*\]\([^)]*\)/.exec(text.slice(i));
      if (m) {
        buffer += m[0];
        i += m[0].length - 1;
        continue;
      }
    }
    if (c === '[' && !inLink) {
      const m = /^\[([^\]]*)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)/.exec(
        text.slice(i),
      );
      if (m) {
        flush();
        const children = parseInline(m[1]!, true);
        const href = safeHref(m[2]!);
        // A link the page may not use keeps only its words.
        if (href) out.push({ type: 'link', href, children });
        else out.push(...children);
        i += m[0].length - 1;
        continue;
      }
    }
    buffer += c;
  }
  flush();
  return out;
}

// One pass over the line: `##` or `###`, spaces, then the rest (review M-1: a lazy pattern with
// optional trailing runs backtracked over long runs of spaces).
const HEADING = /^(#{2,3}) +(.*)$/;

/** A heading's words, without a closing run of # (as in "## Offer ##"); "C#" keeps its #. */
function headingText(rest: string): string {
  const text = rest.trimEnd();
  let end = text.length;
  while (end > 0 && text[end - 1] === '#') end--;
  if (end === text.length) return text;
  return end === 0 || /\s/.test(text[end - 1]!)
    ? text.slice(0, end).trimEnd()
    : text;
}
const BULLET = /^[-*] +(.*)$/;
const NUMBERED = /^\d+\. +(.*)$/;
const DIVIDER = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/** A table row's cells, split on unescaped pipes. */
function cells(line: string): string[] {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);
  const found: string[] = [];
  let cell = '';
  for (let i = 0; i < row.length; i++) {
    if (row[i] === '\\' && row[i + 1] === '|') {
      cell += '|';
      i++;
    } else if (row[i] === '|') {
      found.push(cell.trim());
      cell = '';
    } else cell += row[i];
  }
  found.push(cell.trim());
  return found;
}

/** The text of a run of lines: soft breaks are spaces, a hard break is "\n". */
function joinLines(lines: string[]): string {
  return lines
    .map((line, i) => {
      const last = i === lines.length - 1;
      // endsWith, not a pattern: a pattern over a long run of spaces backtracks (review M-1).
      if (!last && line.endsWith('  ')) return line.trimEnd() + '\n';
      if (!last && /\\$/.test(line)) return line.slice(0, -1) + '\n';
      return line.trim() + (last ? '' : ' ');
    })
    .join('')
    .trim();
}

/**
 * Markdown into blocks. `firstLine` is the line number of the source's first line in its file, so
 * each block can say where it starts (the role checks name the line).
 */
export function parseMarkdown(source: string, firstLine = 1): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const raw = lines[i]!;
    const line = raw.trim();
    const at = firstLine + i;
    if (!line) {
      i++;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({
        type: 'heading',
        level: heading[1]!.length as 2 | 3,
        text: parseInline(headingText(heading[2]!)),
        line: at,
      });
      i++;
      continue;
    }
    if (line.startsWith('|') && DIVIDER.test(lines[i + 1]?.trim() ?? '')) {
      const head = cells(line).map((c) => parseInline(c));
      const dividerCells = cells(lines[i + 1]!).length;
      const rows: { cells: Inline[][]; line: number }[] = [];
      i += 2;
      while (i < lines.length && lines[i]!.trim().startsWith('|')) {
        rows.push({
          cells: cells(lines[i]!).map((c) => parseInline(c)),
          line: firstLine + i,
        });
        i++;
      }
      blocks.push({ type: 'table', head, dividerCells, rows, line: at });
      continue;
    }
    const kind = (l: string) =>
      BULLET.test(l) ? 'bullet' : NUMBERED.test(l) ? 'number' : undefined;
    const listKind = kind(line);
    if (listKind) {
      const items: string[][] = [];
      while (i < lines.length) {
        const l = lines[i]!.trim();
        if (!l) break;
        const k = kind(l);
        if (k && k !== listKind) break;
        if (k) {
          items.push([
            (listKind === 'bullet' ? BULLET : NUMBERED).exec(l)![1]!,
          ]);
        } else if (HEADING.test(l) || l.startsWith('|')) break;
        else items.at(-1)!.push(lines[i]!);
        i++;
      }
      blocks.push({
        type: 'list',
        ordered: listKind === 'number',
        items: items.map((item) => parseInline(joinLines(item))),
        line: at,
      });
      continue;
    }
    const paragraph: string[] = [];
    while (i < lines.length) {
      const l = lines[i]!.trim();
      if (!l || HEADING.test(l) || kind(l)) break;
      if (l.startsWith('|') && DIVIDER.test(lines[i + 1]?.trim() ?? '')) break;
      paragraph.push(lines[i]!);
      i++;
    }
    blocks.push({
      type: 'paragraph',
      text: parseInline(joinLines(paragraph)),
      line: at,
    });
  }
  return blocks;
}

function inlineText(nodes: Inline[]): string {
  return nodes
    .map((n) =>
      n.type === 'text'
        ? n.text
        : n.type === 'br'
          ? '\n'
          : inlineText(n.children),
    )
    .join('');
}

/** The words without their formatting, one block per paragraph (a job posting's description). */
export function plainText(blocks: Block[] | Inline[]): string {
  if (blocks.length && !('line' in blocks[0]!))
    return inlineText(blocks as Inline[]);
  return (blocks as Block[])
    .map((b) => {
      if (b.type === 'list') return b.items.map(inlineText).join('\n');
      if (b.type === 'table')
        return [b.head, ...b.rows.map((r) => r.cells)]
          .map((row) => row.map(inlineText).join(': '))
          .join('\n');
      return inlineText(b.text);
    })
    .join('\n\n');
}
