import { z } from 'zod';
import type { DashboardTrialGroup } from './dashboard-trial.js';

/*
 * What people in the dashboard trial (dashboard-trial.ts) say about it (owner, 25 Dec 2026): two cards
 * on Home, shown to both groups and to nobody else. `three` asks how easy their dashboard is, what was
 * hard and what to change. `easier` asks which of the two dashboards is easier. One answer per person
 * per card; "Not now" or an answer puts that card away for good, on every device.
 */

export const TRIAL_CARDS = ['three', 'easier'] as const;
export type TrialCard = (typeof TRIAL_CARDS)[number];

/** Which dashboard was on screen. `old` is whichever one they had before: today's or the poster. */
export const TRIAL_DASHBOARDS = ['new', 'old'] as const;
export type TrialDashboard = (typeof TRIAL_DASHBOARDS)[number];

/** What the three questions can be about: either dashboard, or the phone app, which is neither. */
export const TRIAL_ABOUT = [...TRIAL_DASHBOARDS, 'app'] as const;
export type TrialAbout = (typeof TRIAL_ABOUT)[number];

export const TRIAL_EASE = ['easy', 'okay', 'hard'] as const;
export type TrialEase = (typeof TRIAL_EASE)[number];

export const TRIAL_HARD = [
  'add_bank',
  'withdraw',
  'share_link',
  'find_tip',
  'change_page',
  'other',
  'nothing',
] as const;
export type TrialHard = (typeof TRIAL_HARD)[number];

export const TRIAL_EASIER = ['new', 'old', 'same'] as const;
export type TrialEasier = (typeof TRIAL_EASIER)[number];

export const TRIAL_COMMENT_MAX = 500;

/** Their own words: control characters out (except new lines), and nothing typed is null. */
const comment = z
  .string()
  .max(TRIAL_COMMENT_MAX)
  .transform((value) => value.replace(/[^\P{Cc}\n]/gu, '').trim() || null)
  .nullable();

/** `POST /v1/me/dashboard-trial/answers`. Only the first question of each card is needed. */
export const trialAnswerSchema = z.discriminatedUnion('card', [
  z
    .object({
      card: z.literal('three'),
      dashboard: z.enum(TRIAL_ABOUT),
      ease: z.enum(TRIAL_EASE),
      hard: z
        .array(z.enum(TRIAL_HARD))
        .max(TRIAL_HARD.length)
        .refine((list) => new Set(list).size === list.length)
        // "Nothing was hard" and a hard thing can't both be true.
        .refine((list) => !list.includes('nothing') || list.length === 1),
      comment,
    })
    .strict(),
  z
    .object({
      card: z.literal('easier'),
      dashboard: z.enum(TRIAL_DASHBOARDS),
      easier: z.enum(TRIAL_EASIER),
      comment,
    })
    .strict(),
]);
export type TrialAnswerRequest = z.infer<typeof trialAnswerSchema>;

/** `POST /v1/me/dashboard-trial/not-now`: puts one card away without an answer. */
export const trialNotNowSchema = z
  .object({ card: z.enum(TRIAL_CARDS) })
  .strict();
export type TrialNotNowRequest = z.infer<typeof trialNotNowSchema>;

/**
 * `POST /v1/me/dashboard-trial/shown`: the card is on their Home. A card that is due can still wait
 * behind a money or bank notice, so only the page knows they were asked.
 */
export const trialShownSchema = trialNotNowSchema;
export type TrialShownRequest = z.infer<typeof trialShownSchema>;

/**
 * `GET /v1/me/dashboard-trial/app`: whether the phone app shows the three questions on its Home now. The
 * app has no second dashboard, so it never asks which one is easier.
 */
export interface MyTrialApp {
  ask: boolean;
}

export interface TrialSaved {
  saved: true;
}

/** How far one card has got, in people. The first three add up to `people`. */
export interface OpsTrialAsked {
  answered: number;
  /** The card was on their Home, and there is no answer: "Not now", or not yet. */
  notAnswered: number;
  /** Never seen it: not due, waiting behind a notice, or they haven't opened Home. */
  notAsked: number;
  /** Everyone listed now, and anyone taken off since who was asked. */
  people: number;
}

/** What people said while one of the dashboards was on their screen. */
export interface OpsTrialDashboardAnswers {
  dashboard: TrialDashboard;
  ease: Record<TrialEase, number>;
  hard: Record<TrialHard, number>;
  /** The three questions for the group of the same name: each person in the group they were asked in. */
  group: OpsTrialAsked;
}

export interface OpsTrialComment {
  id: string;
  /** `t•••@example.com`, as everywhere in Ops. */
  email: string;
  group: DashboardTrialGroup;
  dashboard: TrialAbout;
  card: TrialCard;
  comment: string;
  answeredAt: string;
}

/** `GET /v1/ops/switches/dashboard-trial/feedback`. */
export interface OpsTrialFeedback {
  dashboards: OpsTrialDashboardAnswers[];
  /** What people in either group said about the phone app, in it. */
  app: Pick<OpsTrialDashboardAnswers, 'ease' | 'hard'>;
  easier: Record<TrialEasier, number> & OpsTrialAsked;
  /** Newest first. */
  comments: OpsTrialComment[];
}
