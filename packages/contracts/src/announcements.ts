import { z } from 'zod';
import { PROVIDER_WORD, REGULATORY_CLAIM } from './changelog.js';
import { opsReasonSchema } from './ops.js';

/*
 * Staff announcements by email (owner-approved, 14 Nov 2026). Staff write a subject, a preview line
 * and plain paragraphs (optional **bold**, "- " bullets, one optional button), choose an audience,
 * preview and test it, and a second person approves sending. The worker queues it in batches.
 *
 * The email maker, part 1 (owner-approved, 25 Dec 2026) adds a kind for everyone, and two designed
 * templates beside the plain letter, written with a few line marks (see announcementMarkProblems).
 */

/** The same limits the email template enforces (packages/mail announcement schema). */
export const ANNOUNCEMENT_LIMITS = {
  subject: 120,
  preheader: 150,
  text: 5000,
  buttonLabel: 40,
  buttonUrl: 500,
  heading: 160,
} as const;

export const ANNOUNCEMENT_AUDIENCES = [
  'everyone',
  'free',
  'pro',
  'business_owners',
] as const;
export type AnnouncementAudience = (typeof ANNOUNCEMENT_AUDIENCES)[number];

export const ANNOUNCEMENT_AUDIENCE_WORDS: Record<AnnouncementAudience, string> =
  {
    everyone: 'Everyone with a confirmed email',
    free: 'Free pages only',
    pro: 'Pro pages only',
    business_owners: 'Business owners only',
  };

/**
 * The owner's ruling (14 Nov 2026). News is marketing: only people who turned on "News and
 * announcements" get it. A service notice is about fees, terms or how TipMe works and goes to
 * everyone with a confirmed email, whatever their marketing choices. An update (owner, 25 Dec 2026:
 * greetings, tips, what we are building) goes to everyone too, until they turn updates off.
 */
export const ANNOUNCEMENT_KINDS = ['news', 'service', 'update'] as const;
export type AnnouncementKind = (typeof ANNOUNCEMENT_KINDS)[number];

export const ANNOUNCEMENT_KIND_WORDS: Record<AnnouncementKind, string> = {
  news: 'News',
  service: 'Service notice',
  update: 'For everyone',
};

/** How the email looks. Plain is the letter every announcement was before 25 Dec 2026. */
export const ANNOUNCEMENT_TEMPLATES = ['plain', 'greeting', 'tips'] as const;
export type AnnouncementTemplate = (typeof ANNOUNCEMENT_TEMPLATES)[number];

export const ANNOUNCEMENT_TEMPLATE_WORDS: Record<AnnouncementTemplate, string> =
  {
    plain: 'Plain letter',
    greeting: 'Greeting',
    tips: 'Tips and hacks',
  };

/**
 * The pictures the top one is chosen from: fixed files the website serves (the mail package has their
 * addresses). The database lists them too (announcements_picture).
 */
export const ANNOUNCEMENT_PICTURES = [
  'none',
  'heart-present',
  'home-present',
] as const;
export type AnnouncementPicture = (typeof ANNOUNCEMENT_PICTURES)[number];

export const ANNOUNCEMENT_PICTURE_WORDS: Record<AnnouncementPicture, string> = {
  none: 'No picture',
  'heart-present': 'Heart in a present',
  'home-present': 'New Home in a present',
};

/**
 * The pictures a `[picture]` line may name. A line that starts the text puts its picture at the top,
 * so a new picture needs no database change: add it here and to the mail package.
 */
export const ANNOUNCEMENT_TEXT_PICTURES = [
  'heart-present',
  'home-present',
  'new-year',
  'home-soon',
  'dashboard-new',
  'apps-next',
] as const;

/** What is stored. "Waiting for approval" is a draft with a pending request, never a column. */
export const ANNOUNCEMENT_STATUSES = [
  'draft',
  'sending',
  'sent',
  'cancelled',
] as const;
export type AnnouncementStatus = (typeof ANNOUNCEMENT_STATUSES)[number];
export type AnnouncementState = AnnouncementStatus | 'waiting';

export type AnnouncementTextProblem = 'provider_name' | 'regulatory_claim';

/** Why staff words may not go to users: the payment partner's name, or a claim of approval. */
export function announcementTextProblems(
  text: string,
): AnnouncementTextProblem[] {
  const problems: AnnouncementTextProblem[] = [];
  if (PROVIDER_WORD.test(text)) problems.push('provider_name');
  if (REGULATORY_CLAIM.test(text)) problems.push('regulatory_claim');
  return problems;
}

export type AnnouncementMarkProblem =
  'mark_outside_text' | 'unknown_mark' | 'broken_piece' | 'name_alone';

const PIECE = /^\[([a-z]+)\]\s*(.*)$/i;
/** A piece typed almost right: `[ card ]`, `- [card]`, `**[card]`, `[card` with no end. */
const NEARLY_PIECE =
  /^(?:[-•*#>\s]|\d{1,2}[.)])*\[\s*(?:card|number|picture)\b/i;
/** Only `## Words` is a heading; `#1` and `#hashtag` are words. */
const NEARLY_HEADING = /^(?:#+(?:\s|$)|##)/;
const HEADING = /^##\s+\S/;
/** What a line may start with before its words. */
const LINE_START = /^(?:##|[-•*]|\d{1,2}[.)])\s+/;
/** Number cards side by side; more, or a longer value, would not fit a phone. */
const NUMBERS_IN_A_ROW = 3;
const NUMBER_LENGTH = 10;

/** The parts of `[card] a | b | c`, trimmed. Those pieces are bold already, so stars go. */
const partsOf = (rest: string) =>
  rest
    .replaceAll('**', '')
    .split('|')
    .map((part) => part.trim());

function pieceFits(tag: string, rest: string): boolean {
  const parts = partsOf(rest);
  switch (tag) {
    case 'card':
      return (parts.length === 2 || parts.length === 3) && parts.every(Boolean);
    case 'number': {
      // A sign-up number is a few digits; a name has no limit that fits.
      const value = parts[0]!.replaceAll('{number}', '12345');
      return (
        parts.length === 2 &&
        parts.every(Boolean) &&
        value.length <= NUMBER_LENGTH &&
        !value.includes('{name}')
      );
    }
    case 'picture':
      return (ANNOUNCEMENT_TEXT_PICTURES as readonly string[]).includes(
        rest.trim(),
      );
    default:
      return false;
  }
}

/** Words that are only the name: someone with no page would see nothing there. */
const onlyName = (words: string) =>
  words.includes('{name}') &&
  !/[\p{L}\p{N}]/u.test(words.replaceAll('{name}', ''));

/**
 * Mistakes in the marks staff type, caught before a slip can reach every user. `{name}` and
 * `{number}` stand for the person's page name and sign-up number, in the heading and text only. In
 * the designed templates a line may be a piece: `[card] label | big text | line`,
 * `[number] value | label` or `[picture] home-present`. In a plain letter those lines are just words.
 */
export function announcementMarkProblems(draft: {
  subject: string;
  preheader: string;
  text: string;
  buttonLabel: string | null;
  heading?: string | null;
  template?: AnnouncementTemplate;
}): AnnouncementMarkProblem[] {
  const problems: AnnouncementMarkProblem[] = [];
  const outside = [draft.subject, draft.preheader, draft.buttonLabel ?? ''];
  if (outside.some((words) => /[{}]/.test(words)))
    problems.push('mark_outside_text');
  const inside = `${draft.heading ?? ''}\n${draft.text}`;
  if (/[{}]/.test(inside.replace(/\{(?:name|number)\}/g, '')))
    problems.push('unknown_mark');
  const lines = draft.text.split(/\r\n?|\n/).map((line) => line.trim());
  const designed = (draft.template ?? 'plain') !== 'plain';
  if (designed) {
    let numbers = 0;
    const broken = lines.some((line) => {
      const piece = PIECE.exec(line);
      const tag = piece?.[1]?.toLowerCase();
      numbers = tag === 'number' ? numbers + 1 : 0;
      if (tag !== undefined)
        return numbers > NUMBERS_IN_A_ROW || !pieceFits(tag, piece?.[2] ?? '');
      return (
        NEARLY_PIECE.test(line) ||
        (NEARLY_HEADING.test(line) && !HEADING.test(line))
      );
    });
    if (broken) problems.push('broken_piece');
  }
  const pieces = lines.flatMap((line) => {
    const piece = designed ? PIECE.exec(line) : null;
    return piece ? partsOf(piece[2]!) : [line.replace(LINE_START, '')];
  });
  if ([...(draft.heading ?? '').split('\n'), ...pieces].some(onlyName))
    problems.push('name_alone');
  return problems;
}

const userWords = (max: number, min = 0) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => announcementTextProblems(value).length === 0, {
      message: 'names the payment partner or claims an approval',
    });

/** A TipMe path ("/pro") or an https link. */
const buttonUrl = z
  .string()
  .trim()
  .max(ANNOUNCEMENT_LIMITS.buttonUrl)
  .refine((value) => {
    if (/^\/(?!\/)/.test(value)) return true;
    try {
      return new URL(value).protocol === 'https:';
    } catch {
      return false;
    }
  });

const draftShape = {
  subject: userWords(ANNOUNCEMENT_LIMITS.subject, 1),
  preheader: userWords(ANNOUNCEMENT_LIMITS.preheader),
  text: userWords(ANNOUNCEMENT_LIMITS.text, 1),
  buttonLabel: userWords(ANNOUNCEMENT_LIMITS.buttonLabel, 1).nullable(),
  buttonUrl: buttonUrl.nullable(),
  audience: z.enum(ANNOUNCEMENT_AUDIENCES),
  kind: z.enum(ANNOUNCEMENT_KINDS),
};

const designShape = {
  template: z.enum(ANNOUNCEMENT_TEMPLATES),
  picture: z.enum(ANNOUNCEMENT_PICTURES),
  heading: userWords(ANNOUNCEMENT_LIMITS.heading, 1).nullable(),
};

/** A plain letter's heading is its subject and it has no picture; a designed one has a heading. */
const templateHolds = (value: {
  template: AnnouncementTemplate;
  picture: AnnouncementPicture;
  heading: string | null;
}) =>
  value.template === 'plain'
    ? value.heading === null && value.picture === 'none'
    : value.heading !== null;

const marksFit = (value: Parameters<typeof announcementMarkProblems>[0]) =>
  announcementMarkProblems(value).length === 0;

/** A service notice concerns every account, so it goes to everyone. */
const serviceGoesToEveryone = (value: {
  kind: AnnouncementKind;
  audience: AnnouncementAudience;
}) => value.kind !== 'service' || value.audience === 'everyone';

const bothOrNeither = (value: {
  buttonLabel: string | null;
  buttonUrl: string | null;
}) => (value.buttonLabel === null) === (value.buttonUrl === null);

/** `POST /v1/ops/announcements` (a new draft) and `POST …/preview`. */
export const opsAnnouncementDraftSchema = z
  .object({
    ...draftShape,
    // Defaults: a page opened before the templates existed still saves its plain letter.
    template: designShape.template.default('plain'),
    picture: designShape.picture.default('none'),
    heading: designShape.heading.default(null),
  })
  .strict()
  .refine(bothOrNeither, { message: 'a button needs a label and a link' })
  .refine(serviceGoesToEveryone, {
    message: 'a service notice goes to everyone',
  })
  .refine(templateHolds, {
    message:
      'a plain letter has no heading or picture; the others need a heading',
  })
  .refine(marksFit, {
    message: 'a mark is misspelled, incomplete or outside the text',
  });
export type OpsAnnouncementDraft = z.infer<typeof opsAnnouncementDraftSchema>;

/** The design as sent with an edit, or null when the page sent none of it. */
const designOf = (value: {
  template?: AnnouncementTemplate | undefined;
  picture?: AnnouncementPicture | undefined;
  heading?: string | null | undefined;
}) =>
  value.template !== undefined &&
  value.picture !== undefined &&
  value.heading !== undefined
    ? {
        template: value.template,
        picture: value.picture,
        heading: value.heading,
      }
    : null;

/**
 * `PUT /v1/ops/announcements/:id`: the revision the editor read, so a moved draft is refused. The
 * template, picture and heading come together or not at all: a page opened before they existed sends
 * none, and the draft keeps its own (editAnnouncement checks the two together).
 */
export const opsAnnouncementEditSchema = z
  .object({
    ...draftShape,
    template: designShape.template.optional(),
    picture: designShape.picture.optional(),
    heading: designShape.heading.optional(),
    revision: z.number().int().min(1),
  })
  .strict()
  .refine(bothOrNeither, { message: 'a button needs a label and a link' })
  .refine(serviceGoesToEveryone, {
    message: 'a service notice goes to everyone',
  })
  .refine(
    (value) => {
      const design = designOf(value);
      return design
        ? templateHolds(design)
        : value.template === undefined &&
            value.picture === undefined &&
            value.heading === undefined;
    },
    {
      message:
        'the template, picture and heading come together; a plain letter has no heading or picture, the others need a heading',
    },
  )
  .refine(
    (value) => {
      const design = designOf(value);
      return design === null || marksFit({ ...value, ...design });
    },
    { message: 'a mark is misspelled, incomplete or outside the text' },
  );
export type OpsAnnouncementEdit = z.infer<typeof opsAnnouncementEditSchema>;

/** `POST …/:id/send`: asks a second person to send the revision the asker read. */
export const opsAnnouncementSendSchema = opsReasonSchema
  .extend({ revision: z.number().int().min(1) })
  .strict();
export type OpsAnnouncementSend = z.infer<typeof opsAnnouncementSendSchema>;

/** One announcement, for staff. Counts are whole people. */
export interface OpsAnnouncement {
  id: string;
  subject: string;
  preheader: string;
  text: string;
  buttonLabel: string | null;
  buttonUrl: string | null;
  audience: AnnouncementAudience;
  kind: AnnouncementKind;
  template: AnnouncementTemplate;
  picture: AnnouncementPicture;
  /** Null for a plain letter, whose heading is its subject. */
  heading: string | null;
  state: AnnouncementState;
  revision: number;
  /** Who it would reach now (drafts), counted live. Null once sending started. */
  audienceCount: number | null;
  /** Counted again when the send was approved: the N in "x of N". */
  recipientCount: number | null;
  /** Emails handed to the mail queue so far: the x. */
  queuedCount: number;
  createdAt: string;
  updatedAt: string;
  sendStartedAt: string | null;
  finishedAt: string | null;
  cancelledAt: string | null;
  waitingRequestId: string | null;
}

/**
 * The daily limit (owner, 15 Nov 2026): announcement emails, tests included, waiting in the mail
 * queue or sent in the last 24 hours, against the limit set in Switches. At the limit a send pauses
 * and carries on by itself.
 */
export interface OpsAnnouncementDailyLimit {
  limit: number;
  used: number;
  remaining: number;
  /** When the oldest email counted leaves the 24 hours (room for more), if any was sent. */
  freesAt: string | null;
}

export interface OpsAnnouncementList {
  rows: OpsAnnouncement[];
  dailyLimit: OpsAnnouncementDailyLimit;
  /** False when no announcement provider is set up: nothing can be tested or sent. */
  setUp: boolean;
}

/** The email exactly as it will be sent, rendered by the server's template. */
export interface OpsAnnouncementPreview {
  subject: string;
  html: string;
  text: string;
  /** The same email to someone with no page, so no name. Null when it never says {name}. */
  htmlWithoutName: string | null;
}

/** `POST …/:id/test`: where the test went, masked. */
export interface OpsAnnouncementTestSent {
  toHint: string;
}
