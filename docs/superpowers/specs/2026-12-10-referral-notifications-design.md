# Referral notifications: design

Date: 10 Dec 2026. Status: built (PR #434); approved by the owner, 10 Dec ("Sure, let's go", after Claude's
recommendation of a daily summary email). Builds on `2026-12-08-referral-links-design.md`. No rewards: nothing here mentions money,
commission or payouts. D-07 stays open.

## 1. Intent

The owner made someone a BRM on staging and asked how that person would know (10 Dec). Nothing told them: making a
BRM wrote a row and an audit entry, and sent no email or notice. The referral design never covered notifications.
Owner: "We need to be able to set up all the notifications in-app and all that stuff, email".

## 2. Goals and non-goals

Goals

- N1. A person made a BRM is told at once, in the app and by email, with their link and a way to their Referrals tab.
- N2. A BRM whose role ends is told the same way.
- N3. Every referrer (BRM or not) sees each referral event in the app as it happens: signed up, page live, qualified.
- N4. Every referrer gets at most one referral email a day: a summary of that day's events. No email on a quiet day.
- N5. The summary email can be turned off in Settings → Notifications ("Email me a daily referral summary", on by
  default).

Non-goals: SMS or push; notices to staff; rewards wording; telling anyone about flags, exclusions or reassignment.

Anti-goals: a person learning another's earnings or email; an ordinary referrer learning who signed up; a BRM
told what cheating staff caught; a burst of near-identical emails during a sign-up drive.

## 3. Approaches

| Approach                                     | Trade-off                                                                                               | Outcome                   |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------- |
| A. Email per event                           | Immediate, but a BRM drive (30–100 sign-ups a day) floods the inbox and harms delivery of sign-in codes | Dropped                   |
| B. In-app per event, one daily summary email | Live in the bell for anyone watching; one useful email; one send per active referrer per day            | **Owner's pick (10 Dec)** |
| C. In-app only                               | Quiet, but people who don't open the app never know                                                     | Dropped                   |

## 4. The notices

| Moment                           | Who          | In-app | Email                                                        |
| -------------------------------- | ------------ | ------ | ------------------------------------------------------------ |
| Made a BRM                       | the BRM      | yes    | yes, at once, always (not a preference)                      |
| BRM role ended                   | the BRM      | yes    | yes, at once, always; only if they were told they were a BRM |
| Someone signed up with your link | the referrer | yes    | in the daily summary                                         |
| A referral's page went live      | the referrer | yes    | in the daily summary                                         |
| A referral qualified             | the referrer | yes    | in the daily summary                                         |

- Names: a BRM sees the referred person's handle or business name, as on their Referrals page. Everyone else sees
  "Someone" (spec 2026-12-08 §8: no names for ordinary referrers).
- Excluded referrals give no notices and don't count in summaries. Flags, exclusions, clearing and reassignment send
  nothing to anyone.
- Every referral notice links to the Referrals tab ("See your referrals").
- "Qualified" is shown as a stage, with no word suggesting a reward.

## 5. When the `referrals` switch is off

The Referrals tab is hidden while it is off, so nothing points there. Claude's call:

- Referral event notices and summaries are only made while the switch is on (events happen only then anyway).
- Made a BRM: told at once if the switch is on. If it is off, nobody is told yet; `referral_brms` gets `welcomed_at`,
  and the daily worker run tells every open BRM with no `welcomed_at` once the switch is on. So BRMs set up before
  launch are all told on the first daily run after switch-on.
- BRM ended: told only if `welcomed_at` is set.

## 6. Daily summary

- Runs in the existing daily worker run, after `advanceReferralStages`, so stage moves made that run are included.
- Covers the previous Lagos calendar day (Africa/Lagos). Per referrer with at least one event that day: counts of
  signed up, went live and qualified that day, plus their running totals. A BRM also gets the names for the day (at
  most 20, then "and N more").
- Only to a verified email, only with the preference on, one per person per day (dedupe key by user and day), through
  the existing mail outbox. A missed day is not re-sent on a later day.

## 7. Settings

A new notification preference, `referralSummaryEmails`, default on, in Settings → Notifications. It is shown only
while the `referrals` switch is on. The BRM made and ended emails are not preferences.

## 8. Left to the builder

Notification kinds and their names; the mail template names; whether events are written as notices at the moment
they happen (attach at `/auth/verify`, stage moves in `advanceReferralStages`) or derived; copy, in the app's tone,
with no provider names and no reward words. Phone 390 and desktop 1440 screenshots in the PR.
