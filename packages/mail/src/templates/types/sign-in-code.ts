import { z } from 'zod';
import { defineMailType } from '../define.js';
import { letter } from '../layout.js';

const code = z.string().regex(/^\d{6}$/);

/** Each code email: the same layout, what it is for, and how to treat it. */
export function codeMail(input: {
  id: string;
  subject: string;
  heading: string;
  intro: string;
  reason: string;
}) {
  return codeMailAbout({
    ...input,
    schema: z.object({ code }).strict(),
    sample: { code: '482915' },
    intro: () => input.intro,
    reason: () => input.reason,
  });
}

/** A code email whose words also name what the code is for. */
export function codeMailAbout<T extends { code: string }>(input: {
  id: string;
  subject: string;
  heading: string;
  schema: z.ZodType<T>;
  sample: T;
  intro: (data: T) => string;
  reason: (data: T) => string;
}) {
  return defineMailType<T>({
    id: input.id,
    category: 'security',
    // Every code here is one the person just asked for and is about to type.
    waiting: true,
    sender: 'security',
    preference: null,
    schema: input.schema,
    sample: input.sample,
    render: (data, ctx) =>
      letter(
        {
          tone: 'purple',
          // The code never goes in the subject, which shows on lock screens and in logs.
          subject: input.subject,
          heading: input.heading,
          // The preview line says a code is here, never the code.
          preheader: 'Your code is inside. It works for 10 minutes.',
          blocks: [
            { kind: 'text', text: input.intro(data) },
            { kind: 'code', code: data.code },
            {
              kind: 'warn',
              text: 'It works for 10 minutes. Never share it. TipMe staff will never ask for it.',
            },
          ],
          reason: input.reason(data),
        },
        ctx,
      ),
  });
}

export const signInCode = codeMail({
  id: 'sign_in_code',
  subject: 'Your TipMe sign-in code',
  heading: 'Your sign-in code',
  intro: 'Type it on TipMe to sign in.',
  reason:
    'You get this email because someone asked to sign in to TipMe with this address. If it wasn’t you, ignore it.',
});

/** Names the account it saves, so someone asked to read out a code can tell what it would do. */
export const payoutDestinationCode = codeMailAbout({
  id: 'payout_destination_code',
  subject: 'Confirm your TipMe bank account',
  heading: 'Confirm your bank account',
  schema: z
    .object({
      code,
      // Optional: an email queued before 28 Dec 2026 has the code alone.
      bankName: z.string().trim().min(1).max(120).optional(),
      last4: z
        .string()
        .regex(/^\d{4}$/)
        .optional(),
      /** The business or organisation it is for; none for the person's own. */
      whose: z.string().trim().min(1).max(120).optional(),
    })
    .strict(),
  sample: { code: '482915', bankName: 'Guaranty Trust Bank', last4: '1234' },
  intro: ({ bankName, last4, whose }) =>
    bankName && last4
      ? `Enter this code to have ${whose ? `${whose}’s` : 'your'} TipMe withdrawals paid to ${bankName}, account ending ${last4}.`
      : 'Enter this code to save the bank account your TipMe withdrawals are paid to.',
  reason: () =>
    'You get this email because someone asked to change the bank account on your TipMe account. If it wasn’t you, don’t share this code, and contact support@usetipme.xyz straight away.',
});

/** To the account's own address, before it is closed for good. */
export const accountCloseCode = codeMail({
  id: 'account_close_code',
  subject: 'Confirm closing your TipMe account',
  heading: 'Close your account?',
  intro:
    'Enter this code to close your TipMe account. Your page and your details are removed, and this can’t be undone.',
  reason:
    'You get this email because someone signed in to your TipMe account asked to close it. If it wasn’t you, don’t share this code. End your other sessions in Settings, and contact support@usetipme.xyz straight away.',
});

/** Names the business and who is invited, so an owner who asked for nothing can tell what it would do. */
export const businessOwnerInviteCode = codeMailAbout({
  id: 'business_owner_invite_code',
  subject: 'Confirm a new owner for your business',
  heading: 'Confirm a new owner',
  schema: z
    .object({
      code,
      businessName: z.string().trim().min(1).max(120),
      /** Their @username, or the address typed, partly hidden. None for a link. */
      invitee: z.string().trim().min(1).max(120).optional(),
    })
    .strict(),
  sample: {
    code: '482915',
    businessName: 'The Yellow Chilli',
    invitee: 't•••@example.com',
  },
  intro: ({ businessName, invitee }) =>
    `${
      invitee
        ? `Enter this code to invite ${invitee} to be an owner of ${businessName}.`
        : `Enter this code to make a link that invites an owner to ${businessName}. Anyone with the link can open it, and the first person to accept becomes an owner.`
    } An owner can change its bank and withdraw its money.`,
  reason: ({ businessName }) =>
    `You get this email because someone signed in to your TipMe account asked to invite an owner to ${businessName}. If it wasn’t you, don’t share this code. End your other sessions in Settings, and contact support@usetipme.xyz straight away.`,
});

export const emailChangeCode = codeMail({
  id: 'email_change_code',
  subject: 'Confirm your new TipMe email',
  heading: 'Confirm your new email',
  intro: 'Enter this code to make this your TipMe sign-in email.',
  reason:
    'You get this email because someone asked to use this address for a TipMe account. If it wasn’t you, ignore it.',
});

/** To the current address, before the account moves: it names the new one, partly hidden. */
export const emailChangeApprovalCode = codeMailAbout({
  id: 'email_change_approval_code',
  subject: 'Confirm a change of your TipMe sign-in email',
  heading: 'Is this change yours?',
  schema: z.object({ code, newEmailHint: z.string().min(3).max(260) }).strict(),
  sample: { code: '482915', newEmailHint: 'a•••@example.com' },
  intro: ({ newEmailHint }) =>
    `Enter this code to change your TipMe sign-in email to ${newEmailHint}. This address will stop working for your account.`,
  reason: () =>
    'You get this email because someone signed in to your TipMe account asked to change its email. If it wasn’t you, don’t share this code. End your other sessions in Settings, and contact support@usetipme.xyz straight away.',
});

export const recoveryEmailCode = codeMail({
  id: 'recovery_email_code',
  subject: 'Confirm your TipMe recovery email',
  heading: 'Confirm your recovery email',
  intro:
    'Enter this code to use this address to get back into TipMe if you lose your sign-in email.',
  reason:
    'You get this email because someone added this address as a TipMe recovery email. If it wasn’t you, ignore it.',
});

export const recoveryChangeCode = codeMailAbout({
  id: 'recovery_change_code',
  subject: 'Confirm a change to your TipMe recovery email',
  heading: 'Confirm this change',
  schema: z
    .object({
      code,
      /** The account has none yet. */
      adding: z.boolean().optional(),
    })
    .strict(),
  sample: { code: '482915' },
  intro: ({ adding }) =>
    adding
      ? 'Enter this code to add a recovery email. It can be used to get back into your account.'
      : 'Enter this code to change or remove your recovery email.',
  reason: ({ adding }) =>
    `You get this email because someone is ${adding ? 'adding a recovery email to' : 'changing the recovery email of'} your TipMe account. If it wasn’t you, sign in and end your other sessions in Settings.`,
});

export const recoveryCode = codeMail({
  id: 'recovery_code',
  subject: 'Your TipMe recovery code',
  heading: 'Get back into TipMe',
  intro: 'Enter this code to move your TipMe account to a new sign-in email.',
  reason:
    'You get this email because this is the recovery email of a TipMe account and someone asked to recover it. If it wasn’t you, ignore it.',
});

export const recoveryNewEmailCode = codeMail({
  id: 'recovery_new_email_code',
  subject: 'Confirm your new TipMe sign-in email',
  heading: 'Confirm your new sign-in email',
  intro: 'Enter this code to move a TipMe account to this address.',
  reason:
    'You get this email because someone asked to move a TipMe account to this address. If it wasn’t you, ignore it.',
});
