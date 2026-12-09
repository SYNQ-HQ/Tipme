/*
 * Referral links, staff side and read models (spec 2026-12-08-referral-links-design §6, §8).
 * Split by job: the rule (referral-settings), BRMs and codes (referral-brms), the two serious
 * actions' work (referral-decisions) and the read models (referral-read-models). Everything in
 * `referrals.manage` is audited; no reward or commission is computed anywhere.
 */
export * from './referral-settings.js';
export * from './referral-brms.js';
export * from './referral-decisions.js';
export * from './referral-read-models.js';
