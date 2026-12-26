import { z } from 'zod';
import {
  defineMailType,
  mailLink,
  type MailContext,
  type MailType,
  type RenderedMail,
} from '../define.js';
import { letter, type Block, type Picture } from '../layout.js';

/*
 * The four automatic emails (owner-approved, 26 Dec 2026): finish your page (or put it online),
 * share it, ideas for a first tip, and what to do after it. Each goes to a person once, and never if
 * they have already done it (packages/database, getting-started-mail.ts, behind the
 * `getting_started_emails` switch). In Settings, "guides and suggestions for getting started" turns
 * them off (engagement mail with no switch of its own).
 *
 * None says that nobody visited: visit counting misses some browsers.
 */

const REASON =
  'You get guides and suggestions from TipMe because you have a TipMe account.';

/** Moving pictures and their first frames, in apps/web/public. Sent emails keep asking for them. */
const picture = (name: string, alt: string): Picture => ({
  path: `/email/start-${name}.gif`,
  still: `/email/start-${name}.png`,
  width: 900,
  height: 600,
  alt,
});

const name = z.string().trim().min(1).max(120);

/** "Your page is ready, Ada." A name that ends a sentence itself gets no second full stop. */
const greeted = (words: string, person: string) =>
  `${words}, ${person}${/[.!?]$/.test(person) ? '' : '.'}`;

function start<T>(type: {
  id: string;
  schema: z.ZodType<T>;
  sample: T;
  write: (
    data: T,
    ctx: MailContext,
  ) => {
    subject: string;
    preheader: string;
    heading: string;
    picture: Picture;
    blocks: Block[];
    button: { label: string; path: string };
    /** A small line under the button. */
    after?: string;
  };
}): MailType<T> {
  return defineMailType({
    id: type.id,
    category: 'engagement',
    sender: 'news',
    preference: null,
    bulk: true,
    schema: type.schema,
    sample: type.sample,
    render: (data, ctx): RenderedMail => {
      const { button, after, blocks, ...words } = type.write(data, ctx);
      return letter(
        {
          tone: 'purple',
          look: 'poster',
          reason: REASON,
          ...words,
          blocks: [
            ...blocks,
            {
              kind: 'button',
              label: button.label,
              href: mailLink(ctx, button.path, `${type.id}_button`),
            },
            ...(after ? [{ kind: 'quiet' as const, text: after }] : []),
          ],
        },
        ctx,
      );
    },
  });
}

/** The longest username that fits "Take @…" on the button of a 320 px phone. */
const BUTTON_USERNAME = 13;

export const startFinishPage = start({
  id: 'start_finish_page',
  schema: z
    .object({
      // A username that was free when this was queued, or null when none was good enough.
      username: z.string().min(3).max(30).nullable(),
      // Whether a new page can take tips before it has a bank account: only where TipMe collects.
      bankLater: z.boolean(),
    })
    .strict(),
  sample: { username: 'adaedits', bankLater: true },
  write: ({ username, bankLater }) => ({
    subject: username
      ? `@${username} is free. Want it?`
      : 'Your TipMe page is three small steps away',
    preheader: username
      ? 'We found you a username. Take it, or pick your own.'
      : 'Pick up where you left off.',
    heading: username
      ? 'We found you a username.'
      : 'Your page is three small steps away.',
    picture: picture(
      'finish',
      'The TipMe heart watching a username being typed, until one is free',
    ),
    blocks: [
      ...(username
        ? [
            {
              kind: 'card' as const,
              label: 'Free right now',
              value: `@${username}`,
              text: 'Take it, or pick another one you like better.',
            },
          ]
        : []),
      { kind: 'text', text: 'You’ve made your account. Here’s what’s left:' },
      {
        kind: 'steps',
        items: [
          username ? 'Take your username.' : 'Pick your username.',
          'Add your picture and a line about what you do.',
          bankLater
            ? 'Share your link.'
            : 'Add your bank account, then share your link.',
        ],
      },
    ],
    button: username
      ? {
          label:
            username.length <= BUTTON_USERNAME
              ? `Take @${username}`
              : 'Take this username',
          path: `/sign-up?handle=${username}`,
        }
      : { label: 'Finish my page', path: '/sign-up' },
    after: bankLater
      ? 'You can add your bank account later, even after your first tip.'
      : undefined,
  }),
});

export const startGoOnline = start({
  id: 'start_go_online',
  schema: z.object({ name }).strict(),
  sample: { name: 'Ada' },
  write: (data) => ({
    subject: 'Your TipMe page isn’t online yet',
    preheader: 'It’s made and saved. Put it online when you’re ready.',
    heading: `${greeted('Your page is ready', data.name)}\nIt just isn’t online yet.`,
    picture: picture(
      'online',
      'The TipMe heart behind a finished page with a label: not online yet',
    ),
    blocks: [
      {
        kind: 'text',
        text: 'Until it’s online, nobody can open it or tip you.',
      },
    ],
    button: { label: 'Put my page online', path: '/dashboard/settings' },
    after: 'You can take it offline again whenever you like.',
  }),
});

export const startSharePage = start({
  id: 'start_share_page',
  schema: z.object({ name, handle: z.string().min(3).max(30) }).strict(),
  sample: { name: 'Ada', handle: 'ada' },
  write: (data, ctx) => ({
    subject: 'Your page is live. Let’s get it seen.',
    preheader: 'Here’s a message you can copy and post.',
    heading: `${greeted('Your page is live', data.name)}\nLet’s get it seen.`,
    picture: picture('share', 'The TipMe heart sending someone its TipMe link'),
    blocks: [
      {
        kind: 'text',
        text: 'People can only tip you if they have your link. Here’s a message you can copy:',
      },
      {
        kind: 'warn',
        text: `If you’ve ever enjoyed my work, you can now tip me here: ${new URL(ctx.webOrigin).host}/@${data.handle}`,
      },
      {
        kind: 'text',
        text: 'Post it on your status, put the link in your bio, and send it to the people who already love what you do.',
      },
    ],
    button: { label: 'Share my link', path: '/dashboard' },
  }),
});

export const startFirstTipIdeas = start({
  id: 'start_first_tip_ideas',
  schema: z.object({ name }).strict(),
  sample: { name: 'Ada' },
  write: (data) => ({
    subject: 'Three ways to get your first tip',
    preheader: 'Pick one and try it this week.',
    heading: greeted('Let’s get your first tip', data.name),
    picture: picture(
      'qr',
      'The TipMe heart holding up a sign that says: scan to tip me',
    ),
    blocks: [
      { kind: 'text', text: 'Pick one of these and try it this week.' },
      {
        kind: 'steps',
        items: [
          'Put your code where you work: by the booth, on the counter, beside your chair.',
          'Say it once. “If you enjoyed that, you can tip me. Just scan here.”',
          'Post your link right after good work, while people are still happy.',
        ],
      },
    ],
    button: { label: 'Show my QR code', path: '/dashboard/qr' },
    after: 'Stuck? Reply to this email and we’ll help.',
  }),
});

export const startNextTip = start({
  id: 'start_next_tip',
  schema: z.object({ name, bankSaved: z.boolean() }).strict(),
  sample: { name: 'Ada', bankSaved: true },
  write: (data) => ({
    subject: 'Your first tip. Here’s how to get the next.',
    preheader: 'Three small things that help.',
    heading: `${greeted('You got your first tip', data.name)}\nLet’s get the next one.`,
    picture: picture(
      'first',
      'The TipMe heart, very happy, wearing a rosette with a number one on it',
    ),
    blocks: [
      {
        kind: 'text',
        text: 'Someone saw your work and said thank you with money. These help it happen again:',
      },
      {
        kind: 'steps',
        items: [
          'Post that you got your first tip, with your link under it.',
          'Keep your code where people can see it.',
          data.bankSaved
            ? 'Ask your regulars. They already like what you do.'
            : 'Add your bank account, so you can withdraw.',
        ],
      },
    ],
    button: { label: 'Share my page', path: '/dashboard' },
  }),
});

/** In the order a person meets them. */
export const GETTING_STARTED_TYPES = [
  'start_finish_page',
  'start_go_online',
  'start_share_page',
  'start_first_tip_ideas',
  'start_next_tip',
] as const;
export type GettingStartedType = (typeof GETTING_STARTED_TYPES)[number];
