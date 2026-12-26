import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import type { MailContext, RenderedMail } from '../define.js';
import { letter } from '../layout.js';
import {
  ANNOUNCEMENT_PICTURE_FILES,
  greetingBlocks,
  personWords,
  pictureFile,
  plainBlocks,
  type AnnouncementPictureKey,
} from './announcement-text.js';

/*
 * Staff announcements (owner-approved, 14 Nov 2026). Staff write the subject, a preview line and a
 * body of plain paragraphs, with optional **bold**, "- " bullet lines and one optional button. No
 * HTML: every character they type is escaped. Marketing mail, so it is sent only to people whose
 * email preferences allow it and always carries the email settings link (mail-delivery mailGate).
 *
 * The email maker, part 1 (owner-approved, 25 Dec 2026): two designed templates, Greeting and Tips,
 * and `member_update`, for everyone until they turn it off.
 */

export const ANNOUNCEMENT_LIMITS = {
  subject: 120,
  preheader: 150,
  text: 5000,
  buttonLabel: 40,
  buttonUrl: 500,
  heading: 160,
} as const;

// Users never see the payment partner's name (owner, 1 Nov 2026).
const PARTNER_NAME = /\bbachs\b/i;

const noPartner = (value: string) => !PARTNER_NAME.test(value);

/** A TipMe path ("/pro") or an https link; nothing else can sit behind the button. */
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

export const announcementSchema = z
  .object({
    subject: z
      .string()
      .trim()
      .min(1)
      .max(ANNOUNCEMENT_LIMITS.subject)
      .refine(noPartner),
    preheader: z
      .string()
      .trim()
      .max(ANNOUNCEMENT_LIMITS.preheader)
      .refine(noPartner),
    // Staff's words (named `text`: no mail schema has a `body`, which is how tip notes are kept out).
    text: z
      .string()
      .trim()
      .min(1)
      .max(ANNOUNCEMENT_LIMITS.text)
      .refine(noPartner),
    button: z
      .object({
        label: z
          .string()
          .trim()
          .min(1)
          .max(ANNOUNCEMENT_LIMITS.buttonLabel)
          .refine(noPartner),
        url: buttonUrl,
      })
      .strict()
      .optional(),
    // Absent on mail queued before the templates existed: the plain letter.
    template: z.enum(['plain', 'greeting', 'tips']).optional(),
    picture: z
      .enum([
        'none',
        ...(Object.keys(
          ANNOUNCEMENT_PICTURE_FILES,
        ) as AnnouncementPictureKey[]),
      ])
      .optional(),
    heading: z
      .string()
      .trim()
      .min(1)
      .max(ANNOUNCEMENT_LIMITS.heading)
      .refine(noPartner)
      .nullish(),
    // Who it is for, set when it is queued. Their own words: never checked against ours.
    name: z.string().nullish(),
    number: z.number().int().positive().nullish(),
  })
  .strict();

export type AnnouncementData = z.infer<typeof announcementSchema>;

/** The email in its template. `reason` is the footer's: why this kind of email reached them. */
function announcementLetter(
  data: AnnouncementData,
  ctx: MailContext,
  reason: string,
): RenderedMail {
  const designed = data.template === 'greeting' || data.template === 'tips';
  const blocks = designed
    ? greetingBlocks(data.text, data)
    : plainBlocks(data.text, data);
  // A text that starts with a picture has it at the top, unless one was chosen from the menu.
  const chosen = designed ? pictureFile(data.picture) : null;
  const starts = !chosen && blocks[0]?.kind === 'picture' ? blocks[0] : null;
  if (starts) blocks.shift();
  const picture = chosen ?? starts;
  const first = blocks[0];
  const opening =
    first?.kind === 'rich' ? first.spans.map((span) => span.text).join('') : '';
  // A designed letter's opening goes on the slab, under the heading.
  if (designed && opening) blocks[0] = { kind: 'text', text: opening };
  if (data.button)
    blocks.push({
      kind: 'button',
      label: data.button.label,
      href: data.button.url.startsWith('/')
        ? mailLink(ctx, data.button.url, 'announcement_button')
        : data.button.url,
    });
  return letter(
    {
      tone: 'purple',
      subject: data.subject,
      heading: designed
        ? personWords(data.heading ?? data.subject, data)
        : data.subject,
      preheader: data.preheader || opening,
      blocks,
      reason,
      ...(designed ? { look: 'poster' as const } : {}),
      ...(picture ? { picture } : {}),
    },
    ctx,
  );
}

export const announcement = defineMailType({
  id: 'announcement',
  category: 'marketing',
  sender: 'news',
  preference: null,
  bulk: true,
  schema: announcementSchema,
  sample: {
    // An evergreen example for the staff preview: no prices, no dates (owner, 16 Nov 2026).
    subject: 'A short update from TipMe',
    preheader: 'A few things you can do on TipMe.',
    text: 'Here’s a short update from the TipMe team.\n\n- **Share your page** with its link or QR code, both on your dashboard.\n- **See your tips** any time on the Tips screen.\n\nThanks for being part of TipMe.',
    button: { label: 'Open your dashboard', url: '/dashboard' },
  },
  render: (data, ctx) =>
    announcementLetter(
      data,
      ctx,
      'You get news and announcements from TipMe because you have a TipMe account. Turn them off in Email settings.',
    ),
});

/**
 * A service notice (owner, 14 Nov 2026): a change to fees, terms or how TipMe works, to everyone
 * with a confirmed email whatever their marketing choices. Account mail, so it has no settings link
 * and can't be turned off; bounces, complaints and deleted accounts still stop it (mailGate).
 */
export const serviceNotice = defineMailType({
  id: 'service_notice',
  category: 'account',
  sender: 'news',
  preference: null,
  bulk: true,
  schema: announcementSchema,
  sample: announcement.sample,
  render: (data, ctx) =>
    announcementLetter(
      data,
      ctx,
      'You get this because it is about how TipMe works for you: a change to fees, terms or the service. Every account gets these.',
    ),
});

/**
 * For everyone (owner, 25 Dec 2026): greetings, tips and what we are building, to every account with
 * a confirmed email until they turn these off. Its own switch (mail_preferences.updates, on by
 * default), so turning it off keeps the guides, and turning off the guides keeps it.
 */
export const memberUpdate = defineMailType({
  id: 'member_update',
  category: 'engagement',
  sender: 'news',
  preference: 'updates',
  bulk: true,
  schema: announcementSchema,
  sample: announcement.sample,
  render: (data, ctx) =>
    announcementLetter(
      data,
      ctx,
      'You get greetings, tips and updates from TipMe because you have a TipMe account. Turn them off in Email settings.',
    ),
});
