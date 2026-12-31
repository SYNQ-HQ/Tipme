/*
 * Announcements' words, moved unchanged out of app/ops/announcements/page.tsx so today's page and
 * the poster Announcements (plan 2026-12-14-ops-poster-record) say the same. No React, so the rules
 * can be tested alone.
 */
import {
  ANNOUNCEMENT_AUDIENCE_WORDS,
  ANNOUNCEMENT_KIND_WORDS,
  type AnnouncementKind,
  type AnnouncementMarkProblem,
  type AnnouncementTemplate,
  type OpsAnnouncement,
  type OpsAnnouncementDraft,
} from '@tipme/contracts';

export const EMPTY_DRAFT: OpsAnnouncementDraft = {
  subject: '',
  preheader: '',
  text: '',
  buttonLabel: null,
  buttonUrl: null,
  audience: 'everyone',
  kind: 'news',
  template: 'plain',
  picture: 'none',
  heading: null,
};

/** The kinds, as staff choose them (the owner's rulings, 14 Nov and 25 Dec 2026). */
export const KINDS: { value: AnnouncementKind; label: string; hint: string }[] =
  [
    {
      value: 'update',
      label: 'For everyone',
      hint: 'Every account with a confirmed email, unless they turned these emails off. For greetings, tips and what we are building. Send few of them, and never an offer.',
    },
    {
      value: 'news',
      label: 'News',
      hint: 'For offers and promotions. Only people who turned on “News and announcements” in their email settings. Each email has an unsubscribe link.',
    },
    {
      value: 'service',
      label: 'Service notice',
      hint: 'Everyone with a confirmed email, whatever their email settings. It can’t be turned off, so use it only when the checklist below fits.',
    },
  ];

export const peopleCount = (n: number) =>
  `${n.toLocaleString('en-NG')} ${n === 1 ? 'person' : 'people'}`;

/** One line for the list and the heading: never "sent" for a send still going. */
export function stateWords(
  a: Pick<
    OpsAnnouncement,
    'state' | 'queuedCount' | 'recipientCount' | 'sendStartedAt'
  >,
  paused = false,
): string {
  const progress = `${a.queuedCount.toLocaleString('en-NG')} of ${(a.recipientCount ?? 0).toLocaleString('en-NG')}`;
  switch (a.state) {
    case 'draft':
      return 'Draft';
    case 'waiting':
      return 'Waiting for approval';
    case 'sending':
      return paused
        ? `Paused for the daily limit: ${progress}`
        : `Sending: ${progress}`;
    case 'sent':
      return `Sent: ${progress} queued`;
    case 'cancelled':
      return a.sendStartedAt ? `Cancelled after ${progress}` : 'Cancelled';
  }
}

export const draftOf = (a: OpsAnnouncement): OpsAnnouncementDraft => ({
  subject: a.subject,
  preheader: a.preheader,
  text: a.text,
  buttonLabel: a.buttonLabel,
  buttonUrl: a.buttonUrl,
  audience: a.audience,
  kind: a.kind,
  template: a.template,
  picture: a.picture,
  heading: a.heading,
});

export const sameDraft = (a: OpsAnnouncementDraft, b: OpsAnnouncementDraft) =>
  (Object.keys(EMPTY_DRAFT) as (keyof OpsAnnouncementDraft)[]).every(
    (key) => a[key] === b[key],
  );

/**
 * The draft in another template, its words kept. Only the designed ones have a heading and picture;
 * `before` is what they were before Plain took them away.
 */
export const withTemplate = (
  draft: OpsAnnouncementDraft,
  template: AnnouncementTemplate,
  before?: Pick<OpsAnnouncementDraft, 'heading' | 'picture'> | null,
): OpsAnnouncementDraft =>
  template === 'plain'
    ? { ...draft, template, heading: null, picture: 'none' }
    : draft.template === 'plain'
      ? {
          ...draft,
          template,
          heading: before?.heading ?? draft.subject,
          picture: before?.picture ?? 'none',
        }
      : { ...draft, template };

/** What a designed email's text takes, beside plain paragraphs. */
export const MARKS: { example: string; means: string }[] = [
  { example: 'Thank you, {name}.', means: 'the name on their page' },
  { example: '{number}', means: 'their place in the order of sign-ups' },
  { example: '## A heading', means: 'a heading between sections' },
  { example: '**bold words**', means: 'bold' },
  { example: '1. A step', means: 'a numbered step' },
  { example: '- A point', means: 'a bullet' },
  {
    example: '[card] You are TipMe member | No. {number} | Thank you.',
    means: 'a black card: a label, large words, a line',
  },
  {
    example: '[number] 199 | features and fixes built',
    means: 'a number and its label; up to three lines sit side by side',
  },
  {
    example: '[picture] home-present',
    means:
      'a picture between sections, or at the top if it starts the text: heart-present, home-present, new-year, home-soon, dashboard-new or apps-next',
  },
];

export const markProblemWords: Record<AnnouncementMarkProblem, string> = {
  mark_outside_text:
    '{name}, {number} and other { } work only in the heading and the text. Take them out of the subject, preview line and button.',
  unknown_mark:
    'Something in { } isn’t {name} or {number}, so people would see it as typed.',
  broken_piece:
    'A line with [card], [number], [picture] or # isn’t typed quite right. Check it against the examples under the text: the mark starts the line, a heading is two # and a space, and a number has up to 10 characters.',
  name_alone:
    '{name} is on its own somewhere. Someone with no page has no name to show, so put other words beside it.',
};

/** Who a saved announcement reaches, before the count. */
export const reachWords = (a: Pick<OpsAnnouncement, 'kind' | 'audience'>) =>
  a.kind === 'update'
    ? `${announcementTo(a)}, unless they turned these emails off`
    : `${announcementKind(a.kind)}, ${announcementTo(a).toLowerCase()}`;

/** Emails to start from. Christmas is as the owner approved it (25 Dec 2026); New Year asks what to build (31 Dec 2026). */
export const STARTERS: {
  id: 'new-year-2027' | 'christmas-2026' | 'greeting' | 'tips';
  label: string;
  draft: OpsAnnouncementDraft;
}[] = [
  {
    id: 'new-year-2027',
    label: 'New Year 2027',
    draft: {
      ...EMPTY_DRAFT,
      kind: 'update',
      template: 'greeting',
      subject: 'What should we build for you in January?',
      preheader:
        'Happy New Year. Reply with one thing, and see what’s ready for you now.',
      heading: 'Happy New Year, {name}.\nWhat should we build for you?',
      text: `[picture] new-year

Today, TipMe opens to everyone. You got here first. You’re member **No. {number}**, and that number stays yours however big this gets.

[card] Your turn | What should we build for you in January? | Press reply and tell us one thing: something you wish TipMe did, or something that confuses you. We read every reply, and we’ll choose one to start on this month.

[picture] dashboard-new

## Ready now: your new dashboard

Open it and the first thing you see is what you can withdraw, with your link and QR code just below.

- **Hide your amounts** with one tap.
- **A PIN on your withdrawals**, for one more lock on your money.
- **Half the fee.** We started at 10% of each tip. It’s now 5%, or 3% on Pro.

**Still waiting for your first tip?** Send your link today to one person who already loves your work.

[picture] apps-next

## Next: TipMe for iPhone and Android

We’re building a real app for each, in the style your phone already uses. Neither is out yet. You’ll hear it from us first.

## Let’s talk more this year

Expect a short email about once a month: what we built, what you asked for, and one idea to help you get tipped.

May this be the year your work gets noticed, and tipped well.

With love,
**The team at TipMe**`,
      buttonLabel: 'See your new dashboard',
      buttonUrl: '/dashboard',
    },
  },
  {
    id: 'christmas-2026',
    label: 'Christmas 2026',
    draft: {
      ...EMPTY_DRAFT,
      kind: 'update',
      template: 'greeting',
      picture: 'heart-present',
      subject: 'Merry Christmas. Someone wants to meet you.',
      preheader: 'Plus your TipMe number, and a peek at what’s next.',
      heading: 'Merry Christmas, {name}.\nSomeone wants to meet you.',
      text: `This is TipMe’s new heart. You’re among the first to see it, because you were among the first to trust us.

[card] You are TipMe member | No. {number} | However big this gets, that number is yours. Thank you for being this early.

## What we did with your trust

Since real tips opened on 2 November:

[number] 199 | features and fixes built
[number] 10% → 5% | our fee on each tip, cut in half

[picture] home-present

## And a peek at what’s next

We’re rebuilding TipMe from the first screen to the last. Simpler to read, quicker to use, and with a lot more heart. You’ll see it in the new year.

## One small favour

Our heart doesn’t have a name yet. **Reply to this email with one.** We’ll pick a favourite and tell you who named it.

Rest well if you’re resting. And if you’re working through Christmas, we hope someone tips you well.

With love,
**The team at TipMe**`,
    },
  },
  {
    id: 'greeting',
    label: 'Greeting',
    draft: {
      ...EMPTY_DRAFT,
      kind: 'update',
      template: 'greeting',
      subject: 'Happy new month from TipMe',
      preheader: 'A short hello from all of us.',
      heading: 'Happy new month, {name}.',
      text: `Write one or two sentences here. They sit under the heading.

## What’s new

Say what changed, in plain words.

With love,
**Everyone at TipMe**`,
    },
  },
  {
    id: 'tips',
    label: 'Tips and hacks',
    draft: {
      ...EMPTY_DRAFT,
      kind: 'update',
      template: 'tips',
      subject: 'Three ways to get more tips',
      preheader: 'Each takes about a minute.',
      heading: 'Three ways to get more tips',
      text: `Small things that help people find your page, {name}.

1. Put your TipMe link in your bio.
2. Print your QR code and leave it where people can see it.
3. Say thank you, so people know you saw their tip.`,
      buttonLabel: 'Open your dashboard',
      buttonUrl: '/dashboard',
    },
  },
];

/** The email's own dark rules, applied whatever this screen's theme is. */
export const darkened = (html: string) =>
  html.replace('@media (prefers-color-scheme: dark)', '@media all');

export const announcementKind = (kind: AnnouncementKind) =>
  ANNOUNCEMENT_KIND_WORDS[kind];

/** Who it goes to, in the audience's words: a service notice goes to everyone. */
export const announcementTo = (a: Pick<OpsAnnouncement, 'kind' | 'audience'>) =>
  ANNOUNCEMENT_AUDIENCE_WORDS[a.kind === 'service' ? 'everyone' : a.audience];
