import { z } from 'zod';
import {
  isTipInviteCode,
  TIP_INVITE_AMOUNT_MAX_MINOR,
  TIP_INVITE_NAME_MAX,
  tipInviteName,
} from './tip-invite.js';

/** A page went live, so an invite its owner joined with may be ready (outbox, to the worker). */
export const TIP_INVITE_CHECK_EVENT = 'tip_invite.check';
/** An invite became ready and its supporter's bell has a new notice (outbox, live signal only). */
export const TIP_INVITE_READY_EVENT = 'tip_invite.ready';

const name = z
  .string()
  // Generous before cleaning (spaces collapse); the real limit is checked after.
  .max(TIP_INVITE_NAME_MAX * 8)
  .transform((raw, context) => {
    const cleaned = tipInviteName(raw);
    if (cleaned !== null) return cleaned;
    context.addIssue({ code: 'custom', message: 'Not a name.' });
    return z.NEVER;
  });

export const tipInviteCreateSchema = z
  .object({
    recipientName: name,
    /** Kobo as a decimal string, in whole naira: the tip page can't start on part of a naira. */
    amountMinor: z
      .string()
      .regex(/^[1-9]\d{2,10}$/)
      .refine(
        (value) =>
          Number(value) % 100 === 0 &&
          Number(value) <= TIP_INVITE_AMOUNT_MAX_MINOR,
      ),
    /** Left out by someone signed in with a page: the server uses the name on their page. */
    supporterName: name.optional(),
  })
  .strict();
export type TipInviteCreateRequest = z.infer<typeof tipInviteCreateSchema>;

export const tipInviteEmailSchema = z
  .object({
    email: z.string().max(254).trim().toLowerCase().pipe(z.email().max(254)),
  })
  .strict();
export type TipInviteEmailRequest = z.infer<typeof tipInviteEmailSchema>;

/** The code goes in the body, never the address, so no log or trace keeps it. */
export const tipInviteCodeSchema = z
  .object({ code: z.string().refine(isTipInviteCode) })
  .strict();
export type TipInviteCodeRequest = z.infer<typeof tipInviteCodeSchema>;

/** One invite as its supporter sees it. */
export interface MyTipInvite {
  id: string;
  code: string;
  recipientName: string;
  amountMinor: string;
  status: 'waiting' | 'ready';
  /** ISO; when a waiting one stops working. */
  endsAt: string;
  /** An email was left to say when the page is ready. The address is never sent back. */
  willEmail: boolean;
  /** Ready: the page to tip, or null while that page isn't taking tips. */
  handle: string | null;
}

export interface MyTipInvites {
  /**
   * `browser`: signed out, or signed in without a page: the name is asked and an email may be left.
   * `page`: signed in with a page: its name is used and the bell tells them.
   */
  maker: { kind: 'browser' | 'page'; name: string | null };
  /** False for a page TipMe paused: it can make no invite. */
  allowed: boolean;
  rules: {
    minMinor: string;
    amountsMinor: string[];
    days: number;
    maxWaiting: number;
  };
  /** Ready ones first, then waiting ones, newest first. Ended ones are not here. */
  invites: MyTipInvite[];
}

/** What a person opening the link sees. */
export type OpenedTipInvite =
  | {
      /** `signedOut`: also signed in without a page. `mine`: a page that can be used. */
      state: 'open' | 'mine' | 'joined';
      supporterName: string;
      amountMinor: string;
      signedIn: boolean;
      /** The viewer's own username, for `mine` and `joined`. */
      handle: string | null;
      /** Whether the viewer's own page is open. */
      pageLive: boolean;
    }
  | { state: 'self'; invite: MyTipInvite | null }
  | { state: 'ended'; supporterName: string; days: number }
  | { state: 'told'; supporterName: string }
  | { state: 'used' | 'off' | 'lost' | 'paused' };

/** `ready`: the supporter was told. `waiting`: they will be, once the page is open. */
export interface JoinedTipInvite {
  state: 'ready' | 'waiting' | 'sign_up';
}
