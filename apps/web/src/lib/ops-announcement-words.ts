/*
 * Announcements' words, moved unchanged out of app/ops/announcements/page.tsx so today's page and
 * the poster Announcements (plan 2026-12-14-ops-poster-record) say the same. No React, so the rules
 * can be tested alone.
 */
import {
  ANNOUNCEMENT_AUDIENCE_WORDS,
  ANNOUNCEMENT_KIND_WORDS,
  type AnnouncementKind,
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
};

/** The two kinds, as staff choose them (the owner's ruling, 14 Nov 2026). */
export const KINDS: { value: AnnouncementKind; label: string; hint: string }[] =
  [
    {
      value: 'news',
      label: 'News',
      hint: 'Only people who turned on “News and announcements” in their email settings. Each email has an unsubscribe link.',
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
});

export const sameDraft = (a: OpsAnnouncementDraft, b: OpsAnnouncementDraft) =>
  JSON.stringify(a) === JSON.stringify(b);

/** The email's own dark rules, applied whatever this screen's theme is. */
export const darkened = (html: string) =>
  html.replace('@media (prefers-color-scheme: dark)', '@media all');

export const announcementKind = (kind: AnnouncementKind) =>
  ANNOUNCEMENT_KIND_WORDS[kind];

/** Who it goes to, in the audience's words: a service notice goes to everyone. */
export const announcementTo = (a: Pick<OpsAnnouncement, 'kind' | 'audience'>) =>
  ANNOUNCEMENT_AUDIENCE_WORDS[a.kind === 'service' ? 'everyone' : a.audience];
