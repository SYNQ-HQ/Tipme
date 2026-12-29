import { z } from 'zod';
import { defineMailType, mailLink } from '../define.js';
import { lagosMinute } from '../dates.js';
import { letter, type Block } from '../layout.js';

export const welcome = defineMailType({
  id: 'welcome',
  category: 'account',
  sender: 'hello',
  preference: null,
  schema: z.object({}).strict(),
  sample: {},
  render: (_data, ctx) =>
    letter(
      {
        tone: 'purple',
        subject: 'Welcome to TipMe',
        heading: 'Welcome to TipMe',
        blocks: [
          {
            kind: 'text',
            text: 'One link people can use to tip you. Three steps and you are ready:',
          },
          {
            kind: 'steps',
            items: [
              'Claim your username and add your face.',
              'Add the bank account your money goes to.',
              'Share your link or your QR code.',
            ],
          },
          {
            kind: 'button',
            label: 'Create your page',
            href: mailLink(ctx, '/sign-up', 'create_page'),
          },
        ],
        reason: 'You get this email because you just created a TipMe account.',
      },
      ctx,
    ),
});

export const newSignInNotice = defineMailType({
  id: 'new_sign_in_notice',
  category: 'security',
  sender: 'security',
  preference: null,
  schema: z
    .object({
      deviceLabel: z.string().max(80),
      /** When it happened. Optional: mail queued before it existed has none. */
      at: z.iso.datetime().optional(),
    })
    .strict(),
  sample: { deviceLabel: 'Safari on iPhone', at: '2026-11-05T13:32:00.000Z' },
  render: (data, ctx) => {
    const rows = [
      ...(data.deviceLabel
        ? [{ label: 'Device', value: data.deviceLabel }]
        : []),
      ...(data.at ? [{ label: 'When', value: lagosMinute(data.at) }] : []),
    ];
    return letter(
      {
        tone: 'ink',
        subject: 'New sign-in to your TipMe account',
        heading: 'A new device signed in',
        tag: 'safety',
        // The device is private; the preview line must not name it.
        preheader: 'If this was you, there’s nothing to do.',
        blocks: [
          {
            kind: 'text',
            text: 'Your TipMe account was just signed in to from a device we haven’t seen before.',
          },
          ...(rows.length ? [{ kind: 'facts' as const, rows }] : []),
          { kind: 'quiet', text: 'If this was you, there’s nothing to do.' },
          // The board leaves this out; it is the only instruction for the case that matters.
          {
            kind: 'alarm',
            title: 'Wasn’t you?',
            text: 'Sign in and end that session in Settings.',
          },
          {
            kind: 'button',
            label: 'Check your sign-ins',
            href: mailLink(ctx, '/dashboard/settings#security', 'sessions'),
          },
        ],
        reason: 'You get this email to help keep your account safe.',
      },
      ctx,
    );
  },
});

export const emailChangedNotice = defineMailType({
  id: 'email_changed_notice',
  category: 'security',
  sender: 'security',
  preference: null,
  schema: z.object({ newEmailHint: z.string().max(260) }).strict(),
  sample: { newEmailHint: 'a•••@example.com' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'Your TipMe sign-in email changed',
        heading: 'Your sign-in email changed',
        tag: 'safety',
        // The first text names someone or something private; the preview line must not.
        preheader: 'Your sign-in email changed.',
        blocks: [
          {
            kind: 'text',
            text: `Your TipMe account now signs in with ${data.newEmailHint}. This address no longer works for it.`,
          },
          {
            kind: 'alarm',
            title: 'Wasn’t you?',
            text: 'If this wasn’t you, contact support@usetipme.xyz straight away.',
          },
        ],
        reason:
          'You get this email because this was the sign-in address of a TipMe account.',
      },
      ctx,
    ),
});

/** A recovery email was added or changed; only partly shown, as this can be read on a lock screen. */
export const recoveryEmailSetNotice = defineMailType({
  id: 'recovery_email_set_notice',
  category: 'security',
  sender: 'security',
  preference: null,
  schema: z
    .object({
      how: z.enum(['added', 'changed']),
      recoveryEmailHint: z.string().max(260),
    })
    .strict(),
  sample: { how: 'added', recoveryEmailHint: 'a•••@example.com' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject:
          data.how === 'added'
            ? 'A recovery email was added to your TipMe account'
            : 'Your TipMe recovery email changed',
        heading:
          data.how === 'added'
            ? 'Recovery email added'
            : 'Recovery email changed',
        tag: 'safety',
        // The first text names something private; the preview line must not.
        preheader: 'If this was you, there’s nothing to do.',
        blocks: [
          {
            kind: 'text',
            text: `Your recovery email is now ${data.recoveryEmailHint}. It can be used to get back into your account.`,
          },
          {
            kind: 'alarm',
            title: 'Wasn’t you?',
            text: 'If this wasn’t you, remove it in Settings, end your other sessions there, and contact support@usetipme.xyz straight away.',
          },
          {
            kind: 'button',
            label: 'Check your security settings',
            href: mailLink(ctx, '/dashboard/settings#security', 'sessions'),
          },
        ],
        reason: 'You get this email to help keep your account safe.',
      },
      ctx,
    ),
});

export const recoveryStartedNotice = defineMailType({
  id: 'recovery_started_notice',
  category: 'security',
  sender: 'security',
  preference: null,
  schema: z
    .object({
      newEmailHint: z.string().max(260),
      /** Started by TipMe staff, who are then the ones to stop it. */
      byStaff: z.boolean().optional(),
    })
    .strict(),
  sample: { newEmailHint: 'a•••@example.com' },
  render: (data, ctx) => {
    const stop = data.byStaff
      ? 'If this wasn’t you, contact support@usetipme.xyz straight away.'
      : 'If this wasn’t you, sign in now and cancel it in Settings.';
    return letter(
      {
        tone: 'ink',
        subject: 'Your TipMe account is being moved to a new email',
        heading: 'Someone is moving your account',
        tag: 'safety',
        // The first text names someone or something private; the preview line must not.
        preheader: `It happens in 24 hours. ${stop}`,
        blocks: [
          {
            kind: 'text',
            text: `${data.byStaff ? 'TipMe support started a recovery' : 'A recovery was started'} to move your TipMe account to ${data.newEmailHint}. It happens in 24 hours.`,
          },
          {
            kind: 'alarm',
            title: 'Wasn’t you?',
            text: stop,
          },
          ...(data.byStaff
            ? []
            : [
                {
                  kind: 'button' as const,
                  label: 'Sign in and cancel',
                  href: mailLink(ctx, '/dashboard/settings', 'cancel_recovery'),
                },
              ]),
        ],
        reason: 'You get this email to help keep your account safe.',
      },
      ctx,
    );
  },
});

const howMany = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

const count = z.number().int().min(0);
const switchedOffSchema = z
  .object({
    keys: count,
    webhooks: count,
    connections: count,
    appSecrets: count,
    appWebhooks: count,
  })
  .strict();

/** What stopped with the recovery, what that breaks, and how to start each again. */
function switchedOffBlocks(off: z.infer<typeof switchedOffSchema>): Block[] {
  const apps = (n: number) => `${howMany(n, 'app')} you built`;
  const lines = [
    off.keys && [
      `${howMany(off.keys, 'live key')}.`,
      'A website or shop that uses one won’t work with TipMe until you put a new key in it.',
    ],
    off.webhooks && [
      `${howMany(off.webhooks, 'live webhook')}.`,
      'Check the address is yours before you turn it on again.',
    ],
    off.connections && [
      `${howMany(off.connections, 'connected app')}.`,
      'Connect again only what you know and use.',
    ],
    off.appSecrets && [
      `The secret of ${apps(off.appSecrets)}.`,
      'The app won’t work until you put a new secret in it.',
    ],
    off.appWebhooks && [
      `The live webhook of ${apps(off.appWebhooks)}.`,
      'Add its address again.',
    ],
  ].filter((line): line is [string, string] => Array.isArray(line));
  // Only what this person had: someone with keys alone is told nothing about apps.
  const waits = [
    off.keys && 'live keys',
    off.appSecrets && 'app secrets',
    off.appWebhooks && 'app webhooks',
  ].filter((name): name is string => typeof name === 'string');
  return [
    {
      kind: 'text',
      text: 'In case someone else had them, we also switched off:',
    },
    {
      kind: 'bullets',
      items: lines.map(([what, then]) => [
        { text: what, bold: true },
        { text: ` ${then}`, bold: false },
      ]),
    },
    ...(waits.length > 0
      ? [
          {
            kind: 'text' as const,
            text: `For your safety, new ${new Intl.ListFormat('en-GB').format(waits)} wait until 72 hours after the move.`,
          },
        ]
      : []),
  ];
}

export const recoveryCompletedNotice = defineMailType({
  id: 'recovery_completed_notice',
  category: 'security',
  sender: 'security',
  preference: null,
  schema: z
    .object({
      newEmailHint: z.string().max(260),
      /** What the recovery switched off, when there was anything. */
      switchedOff: switchedOffSchema.optional(),
    })
    .strict(),
  sample: { newEmailHint: 'a•••@example.com' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'Your TipMe account moved to a new email',
        heading: 'Your account moved',
        tag: 'safety',
        // The first text names someone or something private; the preview line must not.
        preheader: 'Every device was signed out.',
        blocks: [
          {
            kind: 'text',
            text: `Your TipMe account now signs in with ${data.newEmailHint}. Every device was signed out.`,
          },
          ...(data.switchedOff ? switchedOffBlocks(data.switchedOff) : []),
          {
            kind: 'alarm',
            title: 'Wasn’t you?',
            text: 'If this wasn’t you, contact support@usetipme.xyz straight away.',
          },
        ],
        reason:
          'You get this email because a recovery of this TipMe account just finished.',
      },
      ctx,
    ),
});

/** Staying vague about why: this can reach an address that isn't the account's owner. */
export const recoveryCancelledNotice = defineMailType({
  id: 'recovery_cancelled_notice',
  category: 'security',
  sender: 'security',
  preference: null,
  schema: z.object({ newEmailHint: z.string().max(260).nullable() }).strict(),
  sample: { newEmailHint: 'a•••@example.com' },
  render: (data, ctx) =>
    letter(
      {
        tone: 'ink',
        subject: 'Your TipMe account recovery was cancelled',
        heading: 'Recovery cancelled',
        // The first text names someone or something private; the preview line must not.
        preheader: 'Its sign-in details stay as they were.',
        blocks: [
          {
            kind: 'text',
            text: data.newEmailHint
              ? `A request to move this TipMe account to ${data.newEmailHint} was cancelled, because the account’s access changed. Its sign-in details stay as they were.`
              : 'A request to recover this TipMe account was cancelled, because the account’s access changed. Its sign-in details stay as they were.',
          },
          {
            kind: 'text',
            text: 'If you still need to recover it, contact support@usetipme.xyz.',
          },
        ],
        reason:
          'You get this email because a recovery of this TipMe account was waiting.',
      },
      ctx,
    ),
});
