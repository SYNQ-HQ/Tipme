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

/** The pictures on offer: fixed files the website serves (the mail package has their addresses). */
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
  'mark_outside_text' | 'unknown_mark' | 'broken_piece';

const BLANK = /\{\s*([a-z_]+)\s*\}/gi;
const PIECE = /^\s*\[([a-z]+)\]\s*(.*)$/i;
/** Number cards side by side; more would not fit a phone. */
const NUMBERS_IN_A_ROW = 3;

/** The parts of `[card] a | b | c`, trimmed. */
const partsOf = (rest: string) => rest.split('|').map((part) => part.trim());

function pieceFits(tag: string, rest: string): boolean {
  const parts = partsOf(rest);
  switch (tag) {
    case 'card':
      return (parts.length === 2 || parts.length === 3) && parts.every(Boolean);
    case 'number':
      return parts.length === 2 && parts.every(Boolean);
    case 'picture':
      return (
        rest.trim() !== 'none' &&
        (ANNOUNCEMENT_PICTURES as readonly string[]).includes(rest.trim())
      );
    default:
      return false;
  }
}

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
  if (outside.some((words) => /\{(name|number)\}/.test(words)))
    problems.push('mark_outside_text');
  const inside = `${draft.heading ?? ''}\n${draft.text}`;
  if (
    [...inside.matchAll(BLANK)].some(
      ([whole]) => whole !== '{name}' && whole !== '{number}',
    )
  )
    problems.push('unknown_mark');
  if ((draft.template ?? 'plain') !== 'plain') {
    let numbers = 0;
    const broken = draft.text.split(/\r\n?|\n/).some((line) => {
      const piece = PIECE.exec(line);
      const tag = piece?.[1]?.toLowerCase();
      numbers = tag === 'number' ? numbers + 1 : 0;
      return (
        numbers > NUMBERS_IN_A_ROW ||
        (tag !== undefined && !pieceFits(tag, piece?.[2] ?? ''))
      );
    });
    if (broken) problems.push('broken_piece');
  }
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
  // Defaults: a page opened before the templates existed still saves its plain letter.
  template: z.enum(ANNOUNCEMENT_TEMPLATES).default('plain'),
  picture: z.enum(ANNOUNCEMENT_PICTURES).default('none'),
  heading: userWords(ANNOUNCEMENT_LIMITS.heading, 1).nullable().default(null),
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
  .object(draftShape)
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

/** `PUT /v1/ops/announcements/:id`: the revision the editor read, so a moved draft is refused. */
export const opsAnnouncementEditSchema = z
  .object({ ...draftShape, revision: z.number().int().min(1) })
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
}

/** `POST …/:id/test`: where the test went, masked. */
export interface OpsAnnouncementTestSent {
  toHint: string;
}
