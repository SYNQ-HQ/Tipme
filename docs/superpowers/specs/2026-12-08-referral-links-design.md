# Referral links: design

Date: 8 Dec 2026. Status: approved by the owner, 8 Dec ("go ahead"). The owner approved the calls marked "my call" on 8 Dec ("the calls are fine, go ahead").

Dropped after the builder check: a "referrer tipped their own referral" flag. Nothing identifies a payer, so nothing
could power it; it can return only if the owner later chooses to record who paid (a D-07 privacy change).

Not an approval: D-04, D-06, D-07 and D-11 stay open. Nothing here says a practice is lawful or approved. Every data
entry below is provisional until D-07 and a legal check.

## 1. Intent

TipMe is bringing Business Relationship Managers (BRMs) on board (careers page: Growth and Partnerships, 3-month
renewable contracts, onboarding and activation targets, pay plus commission or bonus). TipMe needs to know, accurately,
who each BRM brought in and how far each of those people got. Ordinary users get referral links too.

There are no rewards for now. The owner, 8 Dec: "They shouldn't get any rewards for now, that'd be decided, we need the
infra built." TipMe tracks; it does not calculate or pay commission (the owner and HR do that from the numbers).

The owner's words for the flow: "a link with a referral code. On clicking it the referral input spot in the device is
prefilled with that code and can't be editted. The device remembers if someone referred you before and you didn't sign
up and you decide to use another link or url to sign up this time."

## 2. Goals, non-goals, anti-goals

Goals

- G1. Every account can have a referral link and code. Staff can mark an account as a BRM.
- G2. Opening a link remembers the code on that device: the sign-up form shows it in a locked field.
- G3. The device keeps remembering when cookies are cleared, by recognising the device (the owner chose device
  recognition, 8 Dec).
- G4. A referral is fixed to the new account when the account is created, for good. Only staff correct it.
- G5. Each referral moves through stages: signed up → page live → first tip → qualified (first tip added by the
  owner, 18 Dec). "Qualified" is the future reward hook.
- G6. Cheating signals are recorded and shown to staff for review.
- G7. BRMs see their own referrals in their dashboard; staff see everything in /ops.

Non-goals

- Rewards of any kind, and any reward code path. Commission calculation or payment.
- Matching a person across two different devices.
- Any outside fingerprinting service.

Anti-goals (a failure even if it works)

- A BRM silently credited with someone another BRM, or nobody, brought in.
- A BRM or user learning how much a referred person earns.
- The device data leaving TipMe, or being used for anything but referrals and their cheating checks.
- Changing the /ops security check (`OpsGuard`) to fit BRMs.

## 3. Approaches considered

| Approach                                                   | Trade-off                                                                                                                                                  | Outcome                                              |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| A. Server cookie set when the link is opened               | The lock is real (the server decides the code). Lost when cookies are cleared or on another browser                                                        | Kept, as the first layer                             |
| B. Browser storage, sent with the sign-up form             | Simple, but anyone can change the code they send: not good enough for commission                                                                           | Dropped                                              |
| C. Recognise the device across cookie clears (fingerprint) | Survives cookie clears. Look-alike phones (same model, same OS version) can match wrongly; it tracks visitors in a way they can't see; privacy work needed | **Owner's pick (8 Dec)**, built on top of A (see §5) |

My call: C sits on top of A, not instead of it. The cookie is exact, so it wins when it is there; the device match is
used only when the cookie is gone. Every referral records which one found it (`basis`), so staff can see which
referrals rest on the weaker match.

## 4. Codes and links

- A code is 7 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` (no 0/O, 1/I/L), shown upper case, matched without case.
  Staff may set a custom code (4–20 letters, digits, hyphen) for a BRM. Codes never repeat, even after one is switched off.
- The link is `https://usetipme.xyz/r/<CODE>`. It records the code (§5) and sends the visitor to the homepage (or to
  `?next=` when that is a TipMe path). An unknown or switched-off code records nothing and still redirects.
- Every account gets a code the first time it opens its Referrals area (my call: no codes for accounts that never look).
- Staff can switch a code off. Referrals already made keep counting; new opens record nothing.

## 5. Remembering the code on a device

Two layers. Both are first-wins for 30 days (owner approved, 8 Dec). Within 30 days a
second link does not replace the first; after 30 days the next link replaces it.

**Layer 1: referral cookie.** `/r/<CODE>` sets `tipme_ref`, httpOnly, Secure, SameSite=Lax, 30 days, holding the code
and when it was first seen, signed by the server so it can't be edited. If a valid unexpired `tipme_ref` already exists,
it is left alone.

**Layer 2: device recognition.** The `/r/` route serves a tiny page (not a bare redirect) that computes a device
signal set in the browser and posts it, then redirects. The server turns the signals into an HMAC (server-held key,
never in the repo) and stores a device mark: hash → code, first seen, expiry 30 days. Raw signals are never stored. If
the browser blocks the script, layer 1 still works.

- At most 500 device marks are recorded per address per day (owner, 9 Dec: a BRM's drive on one carrier address needs
  far more than 20). Past that, or when the counter can't be read, the mark is skipped and the visit goes on.
- Signals (builder to tune, using only what the browser gives without a permission prompt): user agent, platform,
  screen size and pixel ratio, colour depth, timezone, languages, hardware concurrency, device memory, touch points,
  canvas and WebGL renderer hashes, a fixed audio-context hash. Not the IP address (mobile networks in Nigeria share
  addresses widely).
- Look-alike phones are the main risk. The builder measures collisions across the devices we can test (at least: two
  phones of the same model, an iPhone in Safari, Chrome on Android, desktop Chrome, Safari and Firefox) and records the
  result in the PR. A hash that matches two different codes' marks inside 30 days is not used (no device-basis
  referral), and that is recorded as a flag.
- Safari limits fingerprinting in some modes; expect weaker matching there. That is acceptable: the cookie still works.

**Sign-up asks the server.** The sign-up form calls `POST /referrals/pending` with the device signals in the body (never the URL). The server answers
with the code from the cookie, else from a device mark, else nothing. The field then shows the code locked, with "From a
referral link". With no code, the field is empty, optional and editable, so someone without a link can type one.

**The account is fixed at creation.** When a new account is created (the first verified email code at the shared
`/auth/verify`, whether it started from /sign-up, the business sign-up or /sign-in), the server decides the referral again itself: cookie, else device mark, else the typed code.
It never trusts a code the form sends when the cookie or a mark exists. An account created from /sign-in gets the
cookie or device-mark referral too, so a referred person who taps "Sign in" is still credited; /sign-in shows no typed
field (my call, after the builder check). The locked field sits on /sign-up's email step, before the account exists. An existing account signing in never gets a
referral. A referrer can't refer their own account (it has no code before it exists, so this is about other accounts:
see §7).

## 6. Stages

One row per referred account (`referral_attributions`, unique on the new user). Each stage stores the time it was first
reached and never goes back.

- Signed up: the account exists.
- Page live: the account's tipped page has a `first_published_at`, or a business it owns has been `verified` at least
  once. Whichever comes first; a later suspension does not undo it (stages never go back). My call, after the builder
  check.
- Qualified: within 90 days of sign-up, the account's pages have at least 2 completed tips totalling at least ₦2,000,
  none of them refunded or disputed (owner, 8 Dec: "completed tips at ₦2,000"). TipMe does not tell payers apart: tips
  hold no payer identifier by design, and nothing is written to a supporter's device (docs/00-DECISIONS.md, analytics
  note). The three numbers (2 tips, ₦2,000, 90 days) are staff-settable in /ops with `referrals.manage`, audited; a
  change applies to referrals not yet qualified.
- First tip (owner, 18 Dec): the `completed_at` of the first tip that counts under the qualifying rule (NGN, after
  sign-up and inside the window, no refund that isn't failed and no dispute; a business's tips only from when the
  person joined it as an owner). It sits between page live and qualified, shows no amount anywhere, and a refund after
  it leaves it alone. Qualified implies it: a referral that qualifies gets both. Migration 0170 backfills it (a
  qualified referral whose tips were all refunded since takes its qualified time).

Stages move straight away (owner, 18 Dec) when a tip completes, a page first goes live, a business is verified, or a
refund or dispute lands on a tip: a queued worker job (the outbox, after the change commits) moves that one referral,
scoped to the referred account, and writes the in-app notices while the `referrals` switch is on. The 01:00 run stays
as the safety net, and the unique notice index means nobody is told twice.

A referral flagged and excluded by staff (§8) stops counting, at any stage.

## 7. Cheating signals

Signals raise flags for staff; they never block a sign-up. A flag names the referral and the reason:

- `same_browser`: the new account's `tipme_device` cookie hash matches one in the referrer's sessions.
- `same_device`: the new account's device hash matches a device hash seen on the referrer's sessions.
- `same_bank`: a payout account added by the referred account has the same `account_hash` as one of the referrer's.
- `burst`: more than 5 sign-ups on one code from one device hash in 24 hours.
- `device_collision`: the §5 case (one device hash, two codes).

While `referral_device_match` is on, the device hash is also recorded on each new sign-in session (`sessions.device_fingerprint`, a new
column, kept as long as the session row). That covers every account, because every account can refer. The owner's pick
makes this necessary; it is listed in the privacy register (§10). While the switch is off, no device script runs
anywhere and the column stays empty, so `same_device` only covers sessions from the day it is turned on (my call,
after the builder check).

## 8. Screens

**Dashboard → Referrals (every account).** Link, Copy, Share, QR code, and three counts: signed up, page live,
qualified. No names. BRMs also get a list of the people they brought in: handle (or business name), kind, stage, date
of each stage. No amounts, no flags (so cheaters are not told what was caught). Phone 390 and desktop 1440.

**/ops → Referrals (staff).** Two new permissions in `OPS_CATALOGUE`, group `people`:

- `referrals.view` (not sensitive): BRMs and their counts by date range, any referrer's list, the flag queue, CSV
  export of a BRM's referrals for HR.
- `referrals.manage` (sensitive): mark an account as a BRM (display name, start and end dates) or end it; switch a
  code off; set a custom BRM code; clear or exclude a flagged referral; correct a referral's referrer.

Excluding a referral and correcting a referrer change commission numbers, so both are serious actions (second person,
reason, audited), using the existing approvals flow. Everything else in `referrals.manage` is audited without a second
person. The /ops roles and guard are used as they are.

## 9. Switches

- `referrals` (existing feature-switch system): off by default in production, on in staging. Off: `/r/` still redirects
  but records nothing; sign-up shows no field; the Referrals areas are hidden.
- `referral_device_match`: device recognition (layer 2 and the device flags). Off in production until the owner and a
  legal check say yes (my call, given D-07). With it off, the cookie layer and the other flags still work.

## 10. Privacy

New entries in `docs/security/privacy-register.md` (same format as Giving): the referral cookie, device marks (30 days,
then deleted by the existing daily retention job), the session device hash, referral rows and flags. The privacy page
(`/legal/privacy`) gains a plain paragraph on referral links and device recognition before the device switch is turned
on in production. All entries provisional until D-07 and a legal check.

## 11. Left to the builder

- Table and column names beyond those named here; indexes; the exact signal list and hashing details, within §5.
- The HMAC key's name and where it is set (never in the repo; staging and production keys differ).
- How the tiny `/r/` page looks (TipMe logo only, per the header rule; it is on screen for well under a second).
- Exact copy, using the app's existing tone; no provider names.
