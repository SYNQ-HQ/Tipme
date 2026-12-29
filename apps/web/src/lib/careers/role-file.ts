import {
  parseMarkdown,
  plainText,
  safeHref,
  type Block,
  type Inline,
} from './markdown.ts';

/**
 * One open role is one Markdown file in apps/web/content/careers, edited by the owner on GitHub
 * (how-to: content/careers/README.md). The file name is the web address. Between the two `---`
 * lines at the top are the facts the page needs; below them is the role's text: paragraphs before
 * the first `##` heading are the introduction, and each `## Heading` starts a section.
 *
 * Every check here names the file and the line in plain words, because the owner reads the
 * message on a failed pull request. Kept to relative imports so a plain node test can load it.
 */

export type CareerSection = {
  /** For aria-labelledby: role-<heading in lowercase, with dashes>. */
  id: string;
  /** The heading's words, without formatting. */
  heading: string;
  title: Inline[];
  blocks: Block[];
  /** The "How to apply" section: hidden, bar its heading, once the role closes. */
  apply: boolean;
};

export type CareerRole = {
  slug: string;
  title: string;
  team: string;
  reportsTo: string;
  employmentType: string;
  location: string;
  /** ISO date (YYYY-MM-DD). */
  interviewsBegin: string;
  /** ISO date (YYYY-MM-DD) of the last day to apply; undefined while there is no closing date. */
  closesOn?: string;
  /** `filled: yes`: the hiring is done, so the role is closed whatever its closing date. */
  filled?: true;
  /** ISO date (YYYY-MM-DD) the role was first posted. */
  datePosted: string;
  applyEmail: string;
  /** The start of the subject line; the candidate adds their name. */
  applySubject: string;
  /** The paragraphs before the first heading: "About TipMe and the role". */
  summary: Block[];
  sections: CareerSection[];
  /** The file's last paragraph: the sign-off, shown larger and kept when the role closes. */
  signOff?: Inline[];
  /** The whole text without formatting, for the job posting. */
  description: string;
};

const REQUIRED = [
  'title',
  'team',
  'reportsTo',
  'employmentType',
  'location',
  'interviewsBegin',
  'datePosted',
  'applyEmail',
  'applySubject',
] as const;
const KEYS = [
  ...REQUIRED.slice(0, 6),
  'closesOn',
  'filled',
  ...REQUIRED.slice(6),
];
const DATES = ['interviewsBegin', 'closesOn', 'datePosted'];
const APPLY_HEADING = 'how to apply';

/** A real calendar day written YYYY-MM-DD. */
function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

/** A value with one pair of surrounding quotes removed (so a trailing space can be kept). */
function unquote(value: string): string {
  const m = /^(["'])(.*)\1$/.exec(value);
  return m ? m[2]! : value;
}

/** Problems with square brackets and links on one line of the file. */
function bracketProblems(where: string, line: string): string[] {
  const found: string[] = [];
  // Proper links, then images, are taken out; any bracket left is a placeholder.
  const rest = line.replace(
    /!?\[([^\]]*)\]\(([^()\s]*(?:\([^()\s]*\)[^()\s]*)*)\)/g,
    (all, _text, url) => {
      if (all.startsWith('!')) return all;
      if (safeHref(url) === undefined)
        found.push(
          `${where}: the link "${url}" is not allowed. Links must start with https://, mailto: or /.`,
        );
      return '';
    },
  );
  const placeholder = /\[[^\]]*\]?|\]/.exec(rest);
  if (placeholder)
    found.push(
      `${where}: "${placeholder[0]}" looks like a placeholder. Write the real words; square brackets are only for links like [text](https://…).`,
    );
  return found;
}

function sectionId(heading: string, used: Set<string>): string {
  const base = `role-${
    heading
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'section'
  }`;
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  used.add(id);
  return id;
}

export function parseRoleFile(
  fileName: string,
  text: string,
): { role?: CareerRole; problems: string[] } {
  const problems: string[] = [];
  const at = (line: number) => `${fileName} line ${line}`;
  const slug = fileName.replace(/\.md$/i, '');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*\.md$/.test(fileName))
    problems.push(
      `${fileName}: the file name is the role’s web address, so use only lowercase letters, numbers and dashes, like business-relationship-manager.md.`,
    );

  const lines = text.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  if (lines[0]?.trim() !== '---')
    return {
      problems: [
        ...problems,
        `${at(1)}: the file must start with a line of three dashes (---), then the role’s details.`,
      ],
    };
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === '---');
  if (end === -1)
    return {
      problems: [
        ...problems,
        `${fileName}: the details at the top must end with a line of three dashes (---).`,
      ],
    };

  // The details: `key: value` lines.
  const facts: Record<string, string> = {};
  for (let i = 1; i < end; i++) {
    const line = lines[i]!;
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const m = /^([A-Za-z]+):(.*)$/.exec(line.trim());
    if (!m) {
      problems.push(`${at(i + 1)}: this line must look like "key: value".`);
      continue;
    }
    const [, key, raw] = m as unknown as [string, string, string];
    if (!KEYS.includes(key)) {
      problems.push(
        `${at(i + 1)}: "${key}" is not a detail this page knows. Use only: ${KEYS.join(', ')}.`,
      );
      continue;
    }
    if (key in facts) {
      problems.push(`${at(i + 1)}: ${key} is written twice; keep one.`);
      continue;
    }
    const value = unquote(raw.trim());
    facts[key] = value;
    problems.push(...bracketProblems(at(i + 1), value));
    if (key === 'closesOn') {
      if (value && !isDate(value))
        problems.push(
          `${at(i + 1)}: closesOn must be a date like 2026-12-07, or left empty for no closing date.`,
        );
    } else if (key === 'filled') {
      if (!['', 'yes', 'no'].includes(value.trim()))
        problems.push(`${at(i + 1)}: filled must be yes or no.`);
    } else if (!value.trim())
      problems.push(`${at(i + 1)}: ${key} must not be empty.`);
    else if (DATES.includes(key) && !isDate(value))
      problems.push(`${at(i + 1)}: ${key} must be a date like 2026-12-07.`);
    else if (key === 'applyEmail' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
      problems.push(
        `${at(i + 1)}: applyEmail must be an email address like hr@usetipme.xyz.`,
      );
  }
  for (const key of REQUIRED)
    if (!(key in facts))
      problems.push(
        `${fileName}: ${key} is missing from the details at the top. Add a line like "${key}: …" between the --- lines.`,
      );

  // The text.
  for (let i = end + 1; i < lines.length; i++)
    problems.push(...bracketProblems(at(i + 1), lines[i]!));
  const blocks = parseMarkdown(lines.slice(end + 1).join('\n'), end + 2);
  // The lines that really are part of a table, to tell a broken table from a working one.
  const tableLines = new Set<number>();
  for (const block of blocks)
    if (block.type === 'table') {
      tableLines.add(block.line).add(block.line + 1);
      if (block.dividerCells !== block.head.length)
        problems.push(
          `${at(block.line + 1)}: the row of dashes has ${block.dividerCells} ${block.dividerCells === 1 ? 'cell' : 'cells'} but the header has ${block.head.length}.`,
        );
      for (const row of block.rows) {
        tableLines.add(row.line);
        if (row.cells.length !== block.head.length)
          problems.push(
            `${at(row.line)}: this table row has ${row.cells.length} cells but the header has ${block.head.length}.`,
          );
      }
    }
  // Common slips that would otherwise go live as literal text (review I-3).
  let inBrokenTable = false;
  for (let i = end + 1; i < lines.length; i++) {
    const raw = lines[i]!;
    const line = raw.trim();
    if (line.startsWith('#') && !/^#{2,3} +\S/.test(line))
      problems.push(
        `${at(i + 1)}: a heading starts with ## (or ###) and a space, like "## What we offer". To begin ordinary text with #, write \\#.`,
      );
    const orphan = line.startsWith('|') && !tableLines.has(i + 1);
    if (orphan && !inBrokenTable)
      problems.push(
        `${at(i + 1)}: this looks like a table, but a table needs its header row, then a row of dashes like | --- | --- |, with no blank line between its rows.`,
      );
    inBrokenTable = orphan;
    if (/^\s+([-*]|\d+\.)\s/.test(raw))
      problems.push(
        `${at(i + 1)}: lists inside lists are not supported. Start this line at the left edge.`,
      );
  }

  const first = blocks.findIndex((b) => b.type === 'heading' && b.level === 2);
  const summary = first === -1 ? blocks : blocks.slice(0, first);
  if (summary.length === 0)
    problems.push(
      `${fileName}: write at least one paragraph about the role before the first ## heading.`,
    );
  const used = new Set(['role-about']);
  const sections: CareerSection[] = [];
  if (first !== -1)
    for (const block of blocks.slice(first)) {
      if (block.type === 'heading' && block.level === 2) {
        const heading = plainText(block.text).trim();
        sections.push({
          id: sectionId(heading, used),
          heading,
          title: block.text,
          blocks: [],
          apply: heading.toLowerCase() === APPLY_HEADING,
        });
        if (
          sections.at(-1)!.apply &&
          sections.slice(0, -1).some((s) => s.apply)
        )
          sections.at(-1)!.apply = false;
      } else sections.at(-1)!.blocks.push(block);
    }
  for (const [i, section] of sections.entries())
    if (section.blocks.length === 0) {
      const line = blocks.filter((b) => b.type === 'heading' && b.level === 2)[
        i
      ]!.line;
      problems.push(
        `${at(line)}: the section "${section.heading}" has no text under its heading.`,
      );
    }
  if (!sections.some((s) => s.apply))
    problems.push(
      `${fileName}: add a section headed "## How to apply". When the role closes, the page hides that section.`,
    );

  if (problems.length) return { problems };

  // The file's last paragraph is the sign-off, when it is not the only thing in its section.
  const last = sections.at(-1);
  const tail = last?.blocks.at(-1);
  let signOff: Inline[] | undefined;
  if (last && tail?.type === 'paragraph' && last.blocks.length > 1) {
    signOff = tail.text;
    last.blocks = last.blocks.slice(0, -1);
  }

  return {
    problems,
    role: {
      slug,
      title: facts.title!,
      team: facts.team!,
      reportsTo: facts.reportsTo!,
      employmentType: facts.employmentType!,
      location: facts.location!,
      interviewsBegin: facts.interviewsBegin!,
      ...(facts.closesOn ? { closesOn: facts.closesOn } : {}),
      ...(facts.filled?.trim() === 'yes' ? { filled: true as const } : {}),
      datePosted: facts.datePosted!,
      applyEmail: facts.applyEmail!,
      applySubject: facts.applySubject!,
      summary,
      sections,
      ...(signOff ? { signOff } : {}),
      description: plainText(blocks),
    },
  };
}

/** Every role file together: each one's problems, and no two with one web address. */
export function checkRoles(files: { name: string; text: string }[]): {
  roles: CareerRole[];
  problems: string[];
} {
  const roles: CareerRole[] = [];
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const file of files) {
    const slug = file.name.replace(/\.md$/i, '').toLowerCase();
    if (seen.has(slug))
      problems.push(
        `${file.name}: another role already uses the web address /careers/${slug}.`,
      );
    seen.add(slug);
    const result = parseRoleFile(file.name, file.text);
    problems.push(...result.problems);
    if (result.role) roles.push(result.role);
  }
  // Newest first, then by title.
  roles.sort(
    (a, b) =>
      b.datePosted.localeCompare(a.datePosted) ||
      a.title.localeCompare(b.title),
  );
  return { roles, problems };
}
