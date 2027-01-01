# Settings and switches

Owner's request, 14 Nov 2026: feature switches such as `PAGE_STUDIO_ENABLED` are set by staff in admin, the way
payment and email providers already are, and the system needs fewer environment variables.

This page is the audit of every environment variable the API, the worker and the web app read (from
`apps/api/src/config.ts`, `apps/worker/src/config.ts`, the shared shapes in `packages/payments`, `packages/mail`
and `packages/contracts`, the web app's `process.env` reads, `deploy/*.env.example` and `deploy/compose.*.yml`),
and what happens to each.

## Classes

- **Secret** (keys, tokens, passwords, signing secrets): stays in the environment. A database is the wrong place
  for a credential, and admin must never show one.
- **Infrastructure** (addresses, hosts, database and Redis, ports, origins, process counts, versions, logging):
  stays in the environment. It describes the machine, is needed before the database can be read, or differs per
  copy or per process.
- **Safety gate**: stays in the environment unless moving it is clearly safe. Each says why below.
- **Product switch** (a feature on or off): **moves to admin** (`/ops/switches`).
- **Tunable** (limits, rates, lists): the rate limits and money tunables take the code defaults everywhere
  (owner, 14 Nov 2026): no deploy file names them, and the config keeps each as an optional override.
- **Display setting** (what the web app shows): moves to admin (owner, 14 Nov 2026): the pilot notice and
  the launch time.

Where: **A** API, **W** worker, **Web** the web app (on the server since 26 Nov 2026: a build arg from a GitHub
variable, or a line in the server's env file; `apps/web/DEPLOYMENT.md`), **P** production deploy files, **S** staging deploy
files.

## Product switches: moved to admin

Each is now a row in `feature_switches`, read through `featureOn(db, key)` (cached for 15 seconds in each process,
cleared at once in the process that changed it and, while live updates are on, in every API copy). A **money**
switch is a serious action (`feature_switch.set`: a reason, a fresh code and a second person when one exists); any
other needs a reason and a fresh code. Every change is in the audit log and the switch's own history.

| Variable                  | Switch key              | Money | Default | What it does                                                                                                                                                                                                                                                                                                                                              | Where   |
| ------------------------- | ----------------------- | ----- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `PRO_BILLING_ENABLED`     | `pro_billing`           | yes   | off     | Recipients may buy a Pro month (live money also needs the live gates below)                                                                                                                                                                                                                                                                               | A P S   |
| `PRO_PAY_FROM_BALANCE`    | `pro_pay_from_balance`  | yes   | off     | Pay for Pro from the TipMe balance (waits on the partner's answer, plan Q1)                                                                                                                                                                                                                                                                               | A P S   |
| `PRO_REFUNDS`             | `pro_refunds`           | yes   | off     | Staff refunds of card-paid Pro months (the payment history on the admin page view shows either way)                                                                                                                                                                                                                                                       | A P S   |
| `PRO_AUTO_RENEW`          | `pro_auto_renew`        | yes   | off     | Auto-renew on a saved card: the offer (API) and the `pro.renew` sweep (worker), now one switch                                                                                                                                                                                                                                                            | A W P S |
| `BUSINESS_SHARES_ENABLED` | `business_shares`       | yes   | off     | Business release 2 share agreements, a business's own balance, and the worker's share moves (option B)                                                                                                                                                                                                                                                    | A W P S |
| `TEAM_TIPS_ENABLED`       | `team_tips`             | yes   | off     | Tipping a whole business team (release 2). **Not built yet**: can't be turned on (see below)                                                                                                                                                                                                                                                              | A P S   |
| `BUSINESS_ENABLED`        | `business`              | no    | off     | TipMe for businesses: every business route, and a tip's business member                                                                                                                                                                                                                                                                                   | A P S   |
| `ANALYTICS_ENABLED`       | `analytics`             | no    | on      | Anonymous, cookieless visit counts and server outcomes (owner, 9 Nov 2026; D-07 stays open)                                                                                                                                                                                                                                                               | A W P S |
| `ADULT_PLATFORM_LINKS`    | `adult_platform_links`  | no    | on      | OnlyFans and Fansly links on Pro pages (`adult-platform-links.md`)                                                                                                                                                                                                                                                                                        | A P S   |
| `SUPPORTER_RECOGNITION`   | `supporter_recognition` | no    | on      | The repeat supporters' tick box on Pro pages (`supporter-recognition.md`)                                                                                                                                                                                                                                                                                 | A P S   |
| `GIVING`                  | `giving`                | yes   | off     | TipMe Giving (plan 2026-11-26-tipme-giving-phase1): organisations register and receive gifts through a QR code or link, on pretend money until the money flow is decided. Built (Task 20), off everywhere; **do not turn on in production** (owner, 23 Nov 2026): staging only until O1 is answered in writing. See "Giving: turning it on and off" below | A W     |
| `GIVING_COLLECT`          | `giving_collect`        | yes   | off     | You collect for Giving (phase 2 slice 1): organisations on You collect take gifts through TipMe's own account with our payment partner. Needs `giving` on. Built (plan Task 7: a confirmed gift is booked as money held for the organisation); off everywhere, **staging only**. See "Giving: turning it on and off" below                                | A W     |
| `REFERRALS`               | `referrals`             | no    | off     | Referral links (spec 2026-12-08): every account gets a link and code and a Referrals page with counts. Off, `/v1/referrals/*` answers 404                                                                                                                                                                                                                 | A W     |
| `REFERRAL_DEVICE_MATCH`   | `referral_device_match` | no    | off     | Also remember a referral by a hashed device mark. Off, no device script runs and no device hash is stored; it also needs `referrals` on (only while both are on)                                                                                                                                                                                          | A W     |

Registered while their pull requests were open (all merged since), so they could read the switch instead of adding a variable:

| Variable                   | Switch key          | Money | Default | Pull request                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------- | ------------------- | ----- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PAGE_STUDIO_ENABLED`      | `page_studio`       | no    | off     | #210 `feat/page-studio-1` (no variable: the switch alone, owner 14 Nov 2026); #222 reads it. **Do not turn on until** the web reads #283's tall cover crops (`tall` on the public cover data) through `<picture>` with a media/aspect query, using them only where the cover box is 4:5 or taller, so Stage and Horizon photo covers meet the 2000 ms lab LCP (about 3.3 s on a phone without it; `tests/e2e-perf/lcp.spec.ts`, the parked real-photo test). Then, on merged dev, re-run `pnpm perf:lab` for `/@tobi` and every `/@style*` fixture first |
| `DASHBOARD_POSTER_ENABLED` | `dashboard_poster`  | no    | off     | Plan 2026-12-12 `feat/dashboard-poster-home`: signed-in people see the new poster-style Home; today's Home stays for everyone while it is off. Read by the web from `/health/release` (`dashboardPoster`). No deploy file names the variable                                                                                                                                                                                                                                                                                                             |
| `REFUND_FEE_RETURN`        | `refund_fee_return` | yes   | off     | #193 `feat/business-r2-b`, wired in the API and the worker: a final refund is recorded at once instead of by two staff; that is all it does. A chargeback always returns TipMe's fee, with no switch (owner, 14 Nov 2026). No deploy file names the variable                                                                                                                                                                                                                                                                                             |
| `TIP_REFUNDS`              | `tip_refunds`       | yes   | off     | #221 `feat/tip-refund`: staff "Refund tip" (`tip.refund`, a second person); the supporter gets back the tip minus TipMe's fee. An approval after it is turned off records nothing; a refund already approved is still sent. No deploy file names the variable                                                                                                                                                                                                                                                                                            |
| `YOU_COLLECT`              | `you_collect`       | yes   | off     | You collect plan, Tasks 3–16 (ADR-0016, **PROPOSED**): on, new sign-ups take tips through TipMe's own partner account and add bank details at their first withdrawal. Built (Task 16), **off in every environment**: production stays off until the owner turns it on, after the preconditions in `live-activation.md` (ADR-0016 accepted, P1 in writing). D-04, D-06 and D-07 stay open. What on and off do: [below](#you-collect-turning-it-on-and-off). No deploy file names the variable                                                             |

Switches from merge train 2 (owner, 14 Nov 2026: each PR's flag became a switch before it shipped). None of
these variables was ever in a deploy file, so nothing needs deleting from the servers; each still seeds its
switch on a database with no row yet (local runs and the e2e stack, `playwright.config.ts`). Buying Business
Pro has its own switch, `business_pro_billing`, below.

| Variable                  | Switch key        | Money | Default | What it does                                                                                     | Pull request |
| ------------------------- | ----------------- | ----- | ------- | ------------------------------------------------------------------------------------------------ | ------------ |
| `BUSINESS_PRO_ENABLED`    | `business_pro`    | no    | off     | Business plans: staff and location limits, and the Business Pro price in admin. Needs `business` | #212         |
| `BUSINESS_SIGNUP_ENABLED` | `business_signup` | no    | off     | Signing up as a business with no personal page, the "verified" moment, the account switcher      | #211         |
| `BUSINESS_OWNERS_ENABLED` | `business_owners` | no    | off     | Does nothing: inviting another owner is built and comes with `business`                          | #211         |
| `CAMPAIGN_PAGES_ENABLED`  | `campaign_pages`  | no    | off     | A campaign link's own page (headline, description, cover) above the same tip area                | #220         |

#### Pro in the phone app (28 Dec 2026)

`pro_store_sales` (money, off by default, no variable) lets the phone app sell Pro through Apple and Google
(ADR-0019). It also needs that store's key on the server; with none, the app offers nothing. Off, Pro already bought
goes on. Setting it up, step by step: `store-pro.md`.

#### Notifications on the phone (28 Dec 2026)

`phone_alerts` (not money, off by default, no variable) lets the worker send notifications to phones that have the app
and turned them on (ADR-0020). It also needs Apple's and Google's keys on the worker. Off, the app offers nothing and
nothing is sent. Setting it up, step by step: `phone-alerts.md`.

#### Developer API (December 2026)

Four switches, none with a variable, all off by default. Each changes on its own.

| Switch key            | Money | What it does                                                                                                                                                                                                                          |
| --------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `developer_api`       | no    | The live side of `open.usetipme.xyz`. Off, every call with a live key is refused as not open yet. The website reads it from `/health/release` (`developerApi`), and What's new on the docs site says "isn't open yet" while it is off |
| `developer_test_mode` | no    | Test keys, test checkouts and the pretend pay page, on test tables only. Off, every call with a test key is refused                                                                                                                   |
| `oauth_apps`          | no    | Connect with TipMe: the Apps tab, the consent page, app tokens, Connected apps in Settings and the Ops review queue. Off, all of it is hidden and every app token is refused                                                          |
| `developer_app_fees`  | yes   | A connected app's own fee on top of a tip, You collect only. It can't be turned on until staff set the app fee cap in Ops → Developers (`APP_FEE_CAP_NOT_SET`). Off, no new checkout carries one                                      |

**The docs site doesn't read the last two.** The guides "Connect with TipMe" and "App fees" say "Not open yet" in
their own text, and so do "What is coming" on the first page and the rate limits guide. On the day a switch goes on,
change those pages (their tests in `apps/docs/test` name each line) and run Deploy docs (`docs-site.md`).

#### Checking bank names already saved (9 Dec 2026)

`bank_name_backfill` (not money, off by default) makes the worker compare the bank names You collect recipients saved
before the check existed with their legal names, and send the ones that don't match to staff. Off, only banks added
from now on are checked. Before turning it on: `bank-name-check.md`.

#### Buying Business Pro (22 Dec 2026)

`business_pro_billing` (money, off by default, no variable) lets an owner of a verified business buy a month of
Business Pro. It needs `business`, `business_pro` and `pro_billing` on too, and `live_payments` not held. Real
money also needs live payments on and the business's slug let through, as a page's username is for Pro.

1. Set the Business Pro price in Ops first (Business Pro price). A new database starts at ₦5,000 a month; one
   that already existed keeps the price it has.
2. Turn on `business_pro_billing`.

Off, the plan still reads (`billingOn: false`) and nothing new can be bought. A payment already started still
counts, and a month already paid for runs to its end. Automatic renewals also need `pro_auto_renew`; none is
charged while any of these switches is off. While `live_payments` alone is held, no new renewal is charged, but one
already sent whose answer was lost is still followed up. It is never simply sent again: the provider is first asked
whether it has a charge with our reference, whatever the switches. Paid, it is booked; failed, it is a normal
decline; still processing, or the lookup itself fails, we wait and look again. Only when the provider has no such
charge, and at least 30 minutes after it was last sent, is it sent again with the same key and reference. After 23
hours it is never sent again. A renewal still not settled by then, even one the provider has, opens one issue for
staff, and the business can't buy until it is settled. A suspended business's card isn't charged. Personal Pro
renewals work the same way. Paying from a business's balance isn't offered.

#### Bot check on sign-in codes (22 Dec 2026)

`sign_in_bot_check` (not money, off by default, no variable): asking for a sign-in or sign-up code
(`POST /v1/auth/code`) needs a passed Cloudflare Turnstile check. Off, no page loads anything from Cloudflare.

1. In Cloudflare, make one Turnstile widget per copy, in **Managed** mode, with only that copy's website hostname.
2. **Add** two lines to that copy's env file (they are not there yet), `TURNSTILE_SITE_KEY=` and
   `TURNSTILE_SECRET_KEY=`, and deploy. The secret is the longer key. The API won't start if the same key is in both.
3. Turn the switch on. The API first asks Cloudflare about both keys and refuses, with the reason in Ops:

   | Refusal                          | Meaning                                                                          |
   | -------------------------------- | -------------------------------------------------------------------------------- |
   | `409 SIGN_IN_CHECK_NOT_SET_UP`   | A key is missing                                                                 |
   | `409 SIGN_IN_CHECK_KEYS_REFUSED` | Cloudflare refuses the secret, or the keys are swapped, or they are testing keys |
   | `409 SIGN_IN_CHECK_UNREACHABLE`  | Cloudflare gave no usable answer (none, an error page, a 429). Try again later   |

4. **Prove it is really on.** A pass logs nothing, so a clean log proves nothing. In a private window, block
   `challenges.cloudflare.com` in the browser's developer tools and ask for a code: it **must be refused**. If a code
   arrives, turn the switch off and look for the log events below.
5. Try `/sign-in`, `/sign-up`, a real `/sign-up/claim` link and a real `/account/reset` link (those two send no
   referrer), on a phone and a computer, in an in-app browser (Instagram or WhatsApp) and on a slow connection. Stay
   signed in to Ops until this is done.

Staging may be tested before the privacy wording is approved. **Production: the owner approves the wording and it is
published before the switch goes on.** Production deploys from `main`, so release `dev` to `main` first, with a full
staging pass for that commit and the owner's approval.

**What the API can't tell:** whether the site key is the right one, or allows this website. A site key from another
widget, or a widget without this hostname, refuses everyone (step 5 shows it at once): turn the switch off. If nobody
on staff is signed in, empty `TURNSTILE_SECRET_KEY` on the server and recreate the API: codes then go unchecked.

**The site key is public, the secret is not.** `/health/release` and the pages carry the site key only while the
switch is on and Cloudflare has accepted the secret and refused the site key as a secret. So a real secret in the site
key's place is not published. A string Cloudflare does not know as a secret would be: a mistyped or already deleted
secret, or some other service's. If one was ever there, make a new one.

For up to 30 seconds after turning it on, a page opened before then has no check to run, so its first request is
refused and asks the person to refresh.

What the API does with each request while it is on:

| Case                                                                           | Answer                       | Log event                                |
| ------------------------------------------------------------------------------ | ---------------------------- | ---------------------------------------- |
| Token passes: unused, under 5 minutes old, this website's hostname, our action | The code is sent             | none                                     |
| No token                                                                       | `403 SIGN_IN_CHECK_REQUIRED` | `auth.sign_in_check_refused` (`missing`) |
| Token used, expired, forged, or for another hostname or action                 | `403 SIGN_IN_CHECK_FAILED`   | `auth.sign_in_check_refused`             |
| Cloudflare gives this server no usable answer, token or not                    | The code is sent             | `auth.sign_in_check_unreachable`         |
| Cloudflare refuses our secret key                                              | The code is sent             | `auth.sign_in_check_secret_refused`      |
| The keys are not proven yet, so no page has the site key                       | The code is sent             | `auth.sign_in_check_keys_unproven`       |
| A key was removed while the switch is on                                       | The code is sent             | `auth.sign_in_check_not_set_up`          |

"No usable answer" is none within 3 seconds, a 5xx, a 429, `internal-error`, or anything that isn't siteverify's JSON.
It is asked twice, except after a 429, and the log has the HTTP status. Codes go through on purpose: refusing would let
a flood that gets us limited lock everyone out of signing in.

The last four mean **the check is protecting nothing**. The Switches page says so beside the switch, and one Ops issue
opens (a "Sign-in codes" one, like the spike's), at once for the keys and after 30 seconds without an answer for
Cloudflare. It closes by itself when checks work again or the switch goes off. Fix the key, or wait for Cloudflare. The
ordinary limits hold in every case. If people say they can't get a code while Cloudflare has a partial outage, turn the
switch off: one person, at once.

The browser gets 45 seconds in all, not counting a step the person must do, and says it is still going after 5.

Not covered: recovery codes (`/recover`), the codes for bank, payout, email and phone changes, and entering a code.
`scripts/release-enrol.mjs` has no browser, so its `RELEASE_CHECK_TOKEN` passes instead, on test copies only. A new
page with an email-code form needs `SignInCheckScope` around it and its path in `isSignInCheckPage`.

#### Paying on TipMe's own page (22 Dec 2026)

`own_checkout` (money, off by default, no variable) sends a supporter to `/pay/<tip>` on TipMe instead of the
payment partner's page. Only tips TipMe collects use it (You collect); every other tip keeps the partner's page,
switch on or off. The payment is opened when that page asks for it, not when the tip is made, so a tip whose
supporter never got there is cancelled by the usual expiry, and the partner is never asked about it.

The page is the only one whose security policy lets the partner's script and frames run. If that script doesn't
load within 8 seconds, the page sends the supporter to the partner's page for the same tip. The supporter's email
goes from the browser straight to the partner: no TipMe request, table or log ties it to the tip. Someone signed in
to TipMe on that browser finds their account's email already in the field, and can change it.

Turning it on needs two people, as any money switch does. **Check it on staging first**, in this order, on a page
that uses You collect (the sandbox takes test cards only):

1. **Card.** Turn the switch on and wait 15 seconds. Tip ₦500 from the page. You land on `/pay/<tip>`, pay with a
   test card that needs no code, and the receipt opens by itself.
2. **Code.** Pay with a test card that asks for a PIN or a one-time code. The box for it opens on our page.
3. **Declined.** Pay with a test card that is declined. The page says so, and the same tip can then be paid.
4. **Transfer.** Choose Bank transfer. Check the bank, account and amount, and that the time left counts down. If the
   sandbox can send the money, the receipt opens by itself.
5. **Reload during a transfer.** Reload the page. The same account number comes back.
6. **Back.** Press Back from the payment page, then forward. Nothing is charged twice, and the tip can still be paid.
7. **Blocked script.** Block the partner's script in the browser's tools and open a new tip. The partner's own page
   opens for the same amount.
8. **Switch off in the middle.** Leave a payment open, turn the switch off, then finish it. It still goes through on
   our page. A tip made after that opens the partner's page.

Also pay once from a developer's checkout link and once from a tip button, and check each comes back to its own
receipt. If anything is wrong, turn the switch off: one person, at once.

Off, new tips open the partner's page as before. A payment already opened on our page still finishes there, and a
tip that had not opened its payment yet gets the partner's page. The live payments hold still closes new
payments, the ones not opened yet included. Design: `docs/superpowers/specs/2026-12-22-own-checkout-design.md`.

#### Paying a gift on TipMe's own page (28 Dec 2026)

`own_checkout_gifts` (money, off by default, no variable) does the same for a gift: the giver goes to
`/give/pay/<gift>` on TipMe instead of the payment partner's page. Only gifts TipMe collects use it. A gift paid
straight to an organisation's own partner account keeps the partner's page, switch on or off. It is apart from
`own_checkout`: tips and gifts go on and off separately. **Turn it on in production only after `own_checkout` is on and
settled there** (owner, 28 Dec 2026).

The payment is opened when that page asks for it, not when the gift is made. Everything that can refuse a new gift is
checked again at that moment: the live payments hold, Giving itself, the organisation (paused, closed or not taking
gifts), the branch and purpose, the amount limits, and the gift's 30 minutes. A gift has one payment: the first page it
was opened for, ours or the partner's, is the one it keeps. A gift nobody opened becomes "not paid" after 30 minutes as
before; one opened here has 30 minutes from when it was opened.

The page is always drawn in the redesigned look, whatever `public_redesign` says: no other look was drawn. The email
typed for the receipt is already in the field: it stays in the giver's own browser tab and goes from there to the
partner. No TipMe request, table or log has it beside the payment.

Turning it on, and off, takes two people, as for `own_checkout`. **Check it on staging first**, on an organisation TipMe
collects for: go through the same steps as for tips (card, code, declined, transfer, reload during a transfer, Back,
blocked script, switch off in the middle), starting from the organisation's page and ending on the gift's receipt. Then:

1. **Gift with an email for the receipt.** It is already in the payment page's field, and the receipt email still arrives.
2. **Hold.** Start a gift, turn the live payments hold on, then open its payment page: "Gifts can’t be taken right now".
3. **An organisation on its own account.** Its gifts still open the partner's page.

To stop new payments at once with one person, use the live payments hold. Off, new gifts open the partner's page; a
gift already open on our page finishes there, and one not opened yet gets the partner's page.

#### Redesigned dashboard (24 Dec 2026)

`dashboard_redesign` (not money, off by default, no variable) draws the redesigned version of each dashboard screen
that has been rebuilt, in a new frame. It is apart from `dashboard_poster`. With both on, the redesign wins, but only
on rebuilt screens; every other screen keeps the look it has. Off, every screen is as it is today, except for people in
the trial's new group (below). The website reads it from `/health/release` (`dashboardRedesign`) on each page opened. If
a read fails, the website keeps the last answer it had; a web server that has had none yet treats it as off. It covers the signed-in dashboard only, the welcome included.

`public_redesign` (not money, off by default, no variable) draws the redesigned pages anyone can open without signing
in: tip pages, payment and receipt pages, people and business pages, giving pages and the giver's receipt, sign in
and sign up, account recovery, the page-not-found screen, the website's pages beside Home (Pro, For creators, For
businesses, Careers, Privacy, Terms) and the tip card on other people's websites. Turning it on takes a second person, since it changes what every supporter sees; turning it off
takes one. The website reads it from `/health/release` (`publicRedesign`) and keeps the answer for 15 seconds.

- **A failed read keeps the last answer.** Once it is on, public pages stay redesigned while the API can't answer within
  1.5 seconds, and turning it off shows only after the next good read. A web server that has had no answer yet (just
  started) shows today's pages.
- **Where `dashboard_redesign` is already on:** before 25 Dec 2026 that one switch covered public pages too. After the
  release that splits them, public pages go back to today's look until `public_redesign` is turned on.

The two switches don't need each other and can go on or off in any order. `withdrawal_pin`, `business_free_limits`,
`pro_suggestions`, `browser_lock`, `business_pro_extras` and `collect_moves` need `dashboard_redesign`.
`collect_move_balances` needs `collect_moves`; run [the sandbox check](old-money-sandbox-check.md) before it goes on where payments are real.

The rebuilt screens are listed in `apps/web/src/lib/dashboard-redesign.ts` (`REBUILT`). A screen joins the list in the
pull request that builds it, once the owner has approved it on the review board. **Keep it off in production until every
batch is approved** (owner, 24 Dec 2026).

`ops_redesign` (not money, off by default, no variable) draws Ops itself in the redesigned dashboard's look (27 Dec
2026). It needs no other switch, and one person can turn it on or off. The website reads it from `/health/release`
(`opsRedesign`) on each page opened; if it can't be read, Ops shows today's look. Every page and action is today's. The
difference in use: nothing is held any more. A press opens "Are you sure?" or the sheet that asks why, and a written
reason, a fresh code and a second person are asked exactly where they are today. If anything looks wrong, turn it off on
Ops → Switches and reload.

Tests draw it in one browser without the switch: `DASHBOARD_REDESIGN_PREVIEW=1` on the web server (set only by
`playwright.config.ts`, never in a deploy file) and the cookie `tm-redesign=1`. Without the setting the cookie does
nothing.

#### Getting started emails (26 Dec 2026)

`getting_started_emails` (not money, off by default, no variable) lets TipMe send four emails by itself, on the hour from
09:00 to 18:00 in Lagos. Turning it on takes a second person, since nobody presses send after that; turning it off takes
one.

| Email (its name in Ops, Email)                  | Who gets it                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------ |
| Finish your page (`start_finish_page`)          | Signed up 1 day ago, no page. Offers a username that is free at that moment    |
| Put your page online (`start_go_online`)        | Made a page 1 day ago and never put it online                                  |
| Share your page (`start_share_page`)            | Online for 2 days, no visit counted, no tip. Not sent while `analytics` is off |
| Ideas for a first tip (`start_first_tip_ideas`) | Online for 7 days, no tip                                                      |
| After a first tip (`start_next_tip`)            | A first tip 1 day ago, not sent back or disputed                               |

- **Once each, ever**, and only if it is still to do when it is queued. At most one a week per person, counting
  greetings, tips and news. A service notice doesn't count.
- **The last three ask for tips**, so they go only while `live_payments` is on, and only for a page that could take a tip
  at that moment, by checkout's own rule. Someone who still has payments to set up doesn't get them.
- **Sent within the hour or dropped.** If the email service is down for that long, the email isn't sent late: it is worked
  out again at the next hour, at most five times.
- **Only recent moments.** An email goes within 10 days of its moment, so turning the switch on never mails every old
  account.
- **Not** to someone who had turned off "guides and suggestions" or "Greetings, tips and updates". "Finish your page" also
  isn't sent to anyone who is or was a business owner or manager, on a Giving team or on staff, who has an API key or an
  app, or whose address has an open invitation to a business or a Giving team. Someone who chose "for businesses" at
  sign-up and stopped there does get it: that choice isn't recorded.
- **Opening your own page counts as a visit**, so "share your page" reaches fewer people than you may expect.
- **The announcements' email service must be set up** (`BREVO_API_KEY` and `ANNOUNCEMENT_FROM_ADDRESS`). Without it nothing
  is queued, and the worker logs `getting_started.no_email_service` every hour.
- They go through the announcements' email service, inside `announcement_daily_limit`, and wait while an announcement is
  being sent. An announcement doesn't wait for them, so one sent soon after can be a person's second that week.
- **Before turning it on:** send a test of each on staging to a real inbox, and be sure someone reads the replies:
  "Ideas for a first tip" invites them.
- **The username isn't held.** If someone takes it first, sign-up says so and they pick another.

#### Deleting old data (27 Dec 2026)

Two switches, neither money, both off by default with no variable. **Leave both off until a lawyer has confirmed the
periods.** Nothing brings deleted data back except a backup, so turning either on takes a second person; turning it off
takes one and stops the next run. The worker runs them last on the 01:00 Lagos analytics job.

- **`delete_closed_notes`**: closing an account deletes the notes supporters sent with its tips, and each night the notes
  of accounts closed earlier (the first night after turning it on clears all of those). A developer's checkout loses its
  copy too. A note stays while its tip has an undecided dispute or refund, or an open issue names the tip.
- **`delete_expired_records`**, two parts:
  - Five years after an account closes: its bank rows, bank-name reviews and partner accounts. Its withdrawals stay and
    name no bank. An account with money still moving is left whole.
  - From 1 January, eight calendar years on (a 2026 payment: 1 January 2034): supporters' names, dispute evidence, staff's
    refund reasons and the partner's references go from tips, withdrawals, refunds and Pro payments, whether or not the
    account is still open. Amounts, dates and results stay. Anything unfinished is left whole.

What can't be deleted: the ledger, the status history and partner events nobody could match refuse every change
(`0001_invariants.sql`, `0007_unmatched_events_append_only.sql`). They name tips and withdrawals by id, never a person.
Not covered: a business's or an organisation's own bank, and gifts (Giving has its own periods in the privacy register).
The log lines are `retention.closed_notes` and `retention.expired_records`, with counts only.

#### Invites to get a tip (28 Dec 2026)

`tip_invites` (not money, off by default, no variable) lets anyone make a link that asks one person who isn't on TipMe to
make a page. No money is taken, held or promised: once the page is open, the supporter tips from it as today. Turning it
on takes a second person; turning it off takes one.

- **On:** `/invite` (make one, and see your own) and `/i/<code>` (the person opening it) work. The way in shows at an
  address nobody has and on a paid tip's receipt, both only with `public_redesign` on as well.
- **Off:** the way in is gone, `/v1/tip-invites` answers 404, and both pages say "Invites are closed right now". Nothing
  is deleted: invites work again if it goes back on before their 14 days end. Nobody is told a page is ready while it is
  off; the next sweep after it goes on tells those still inside their 14 days.
- **Limits, set in the code** (`TIP_INVITE_*`, `packages/database/src/operations/tip-invites.ts`): 14 days, 10 waiting per
  supporter.
- **Emails left by people without an account** are sealed, used once and deleted. The worker's `tip_invites.sweep`, every
  15 minutes, deletes those of invites that ended, whatever this switch says, and clears the address, words and masked
  address of the sent email. Its log line `tip_invites.swept` holds counts only.
- **"I don't know this person"** closes the invite and opens one `invite_reported` issue (issues-inbox.md).

#### Tips from abroad, in dollars (28 Dec 2026)

`dollar_tips` (money, off by default, no variable) lets a supporter with a card from another country tip in dollars, on
`/pay/<tip>`, card only. The supporter pays the card cost on top. The person tipped is owed naira, fixed when the tip is
quoted. Turning it on, and off, takes two people. Design: `docs/superpowers/specs/2026-12-28-tips-from-abroad-design.md`;
decision: `docs/adr/ADR-0018-tips-from-abroad.md`. **It stays off in production** until that design's last section is done.

- **It needs `own_checkout` on**, and `own_checkout` can't be turned off while this is on: turn this off first.
- **It needs its settings** (Ops, `dollar_tips.change`, a second person): the card cost, the smallest tip and an optional
  cushion. None are in the code. Without them it can't be turned on (`DOLLAR_TIPS_NOT_SET`).
- **It can't be turned on where payments are real** (`DOLLAR_EXCHANGE_NOT_READY`) until the owner says the exchange has been
  tried and may be used.
- **The dollars are exchanged by the worker**, once an hour (`dollars.exchange`), oldest tips first, as soon as they are
  available at the partner. It carries on when the switch is off. Its log lines are `dollar_exchange.step` and
  `dollar_exchange.failed`. One exchange is made at a time: `dollar_exchange_requests` has each, `asked` until its outcome is
  known. Never change or remove a row there.
- **A page offers dollars** only with `public_redesign` on as well, and only when TipMe collects its tips.
- **The rate** is read from our payment partner as a tip is quoted, never typed in. If it can't be read, or it is more than
  10% away from the last good one of the past day, dollar tips answer "closed right now".
- **Off:** no new dollar tip can be quoted. One already quoted or opened finishes.
- **The books** keep dollars and naira apart: a paid dollar tip has two entries, `payment.<attempt>` in naira and the same
  with `.usd` in dollars. Its share waits in `awaiting_exchange`, which is not money TipMe holds, and shows to the creator as
  on its way. It can be sent and withdrawn only after its exchange.
- **A refund** gives back the tip less TipMe's fee, in dollars; the card fee is kept. It needs that many dollars in TipMe's
  own balance at the partner. A refund or dispute the partner reports in another currency than the payment is never booked:
  a money issue asks staff to look.
- **One tip's dollars** (staff with `payments.repair`): `GET /v1/ops/tips/<tip>/dollars` says what the card was charged, the
  rate, and whether it was exchanged.

#### Pro suggestions (31 Dec 2026)

`pro_suggestions` (not money, off by default, no variable) shows one small card at a time on the redesigned Home: a free
code for a place first, and Pro only when what the person already does gives a reason (what Pro would have saved last month
after its price, a code that brings tips when their plan has no room for another, or a Pro style they looked at on three
days). It starts after three paid tips. "Not now" hides every suggestion on Home for 30 days. The Pro page then says
whether Pro is worth it for that person, and a business owner whose three free staff spots are used sees what Business Pro
has. It needs `dashboard_redesign`. One person can turn it on or off. Off, none of it shows and nothing is remembered.

`suggestion_marks` holds only each "Not now" and, per Pro style, how many days it was tried and the last one.

#### Withdrawal PIN (24 Dec 2026)

`withdrawal_pin` (money, off by default, no variable) makes a person enter a 4-digit PIN on each withdrawal of
their own balance, a business's they own, or their app's earnings, and when they pay for Pro from their balance
(ADR-0017). Giving withdrawals never ask. Only the redesigned screens can set or ask for a PIN, so the two switches go
in one order:

- **On:** `dashboard_redesign` first, for everyone, then the PIN. Before that the admin answers `409 SWITCH_NEEDS_ANOTHER_ON`.
- **Off:** the PIN first, then `dashboard_redesign`. Before that it answers `409 SWITCH_NEEDED_BY_ANOTHER`.

- **Turn it on** only after every API copy runs a release with the PIN: an older copy would not ask for it.
- **The redesigned Business and App earnings screens ask too**, and an owner who has no page can set their PIN there. The
  old screens can't ask: they say the PIN is needed and that nothing was sent.
- **It is read from the database for each withdrawal**, not from the 15-second copy. If it can't be read, withdrawals
  answer 503 and nothing is paid.
- **Off again**, withdrawals ask for nothing. PINs, locks and 24-hour waits are kept for the next time it is on.
- **Someone locked out** sets a new PIN with the code we email them, then waits 24 hours. For 72 hours after their
  sign-in email changed they can't replace a PIN. Staff can't see, set or clear one.
- **Before changing `AUTH_CODE_SECRET`**, turn this off: every stored PIN stops matching, so people would be locked out
  one by one. Clear `withdrawal_pins` as part of that change, before turning it on again.

#### Website lock (31 Dec 2026)

`browser_lock` (not money, off by default, no variable, needs `dashboard_redesign`) adds "Lock this browser" to Settings,
Sign-in and security (ADR-0026). A browser that turns it on locks 15 minutes after it was last used, and opens with the
withdrawal PIN or a code sent to the account's email. The server refuses everything else until then.

- **Turn it on** only after every API copy runs a release with the lock: an older copy would answer a locked browser.
- **It works without `withdrawal_pin`.** Then only the emailed code opens a browser.
- **Wrong PINs count with a withdrawal's**: five in a row lock withdrawals too, until a new PIN is set.
- **Someone locked out** presses "Email me a code", or signs out and signs in again. Staff can't open a browser for them.
- **Off again**, every browser opens at once. Those that had the lock have it again if the switch goes back on.

#### Business Pro extras (1 Jan 2027)

`business_pro_extras` (not money, off by default, no variable, needs `dashboard_redesign`) gives businesses on Business
Pro their reports: a month, three months or a year, on screen, as a PDF and as a spreadsheet (ADR-0027). The server also
asks for `business_pro`.

- **On the 1st at 07:00 Lagos**, after the personal recaps, each owner with a confirmed email gets "Your November report
  is ready" for a business that was tipped that month. It has counts, never an amount. Each owner can turn it off in
  Reports or from the email. Once per owner, business and month: running the job again sends nothing twice.
- **Their accountant** (ADR-0028): an owner can name one email in Reports. That person gets a link each month, after the
  owners' emails, and opens the reports with a code sent to them; they have no TipMe account. Staff can't see or open the
  link. If the accountant says it stopped working, the owner removed or replaced them, the business left Business Pro or
  is paused, or this switch is off: the owner adds them again, which makes a new link.
- **The customers' page** (ADR-0029): an owner's cover, colour, welcome, place photos and hours. Customers see them only
  with `public_redesign` on too. When Business Pro ends they get the plain page; what the owner saved is kept.
- **More to print**: a folding table card and a sheet of six stickers, and a third colour, the customers' page's. On Free
  they show as an example that can't be printed. The codes are the same ones, so anything already printed keeps working.
- **A new name** (ADR-0030): an owner asks for one in Details, up to three approved in any 12 months, and staff decide it
  on the business's page in Ops (`business.rename`, `admin-roles.md`). Customers see the old one until then.
- **Turn it on** only after every API and worker copy runs a release with the reports, the accountant's access, the
  customers' page and new names, and the Privacy page covers an accountant's email.
- **Turning it on shows past months at once**, because a report is added up when it is opened. Nothing is stored.
- **Off again**, the reports, the emails and accountants' links stop, and customers see the plain page within five minutes. Who turned the email off,
  each accountant, and what each owner saved for the customers' page are kept. A name already approved stays; one still
  waiting can be decided by staff, but its owners can't see or cancel it.

#### Moving older accounts to You collect (1 Jan 2027)

`collect_moves` (money, off by default, no variable) lets staff offer a move to You collect to the people whose tips still
go to an account of their own, and lets those people accept it (ADR-0016's amendment). It needs `dashboard_redesign`, and
offers work only while `you_collect` is on. Turning it on takes a second person.

- **Before turning it on:** every API and worker copy runs the release that has it. An older copy doesn't know the offer,
  and would refuse the bank form for someone taking it up.
- **While it is on:** **Ops → Older accounts** lists everyone it is for and what stops each one. An offer needs a
  second person (`collect.move`) and sends one email. It lasts 14 days, to the end of the last day in Lagos.
- **Who can't be offered one:** anyone whose account ever had a tip, and anyone with something unsettled: a payment, a
  withdrawal, a hold, a recovery, a suspended page, no confirmed email.
- **Turning it off** hides open offers and refuses new ones at once. An offer still inside its 14 days works again if it is
  turned back on. People who moved stay moved: nothing puts anyone back.

#### Business Free's limits after Business Pro (24 Dec 2026)

`business_free_limits` (money, off by default, no variable, needs `dashboard_redesign`) limits who can take tips at a
business whose Business Pro has ended to what Business Free covers: 3 staff at 1 location. Nobody is removed. Owners
choose who on the redesigned Business page, so `dashboard_redesign` must be on first. With `business_pro` off nobody is paused.

- **Who is affected:** only a business whose Business Pro has ended and that has more than 3 staff or 1 open location. The
  minute job `pro.expire` works through them.
- **When it starts:** when the grace days end, if the 7-day reminder (or the refused-card mail) gave that date to every
  owner. Otherwise, for one that had already ended when this was turned on or that ended with a refund, 7 days after its
  owners are emailed. The date is `businesses.free_limit_starts_at`; a paid month clears it, and so does ending
  within the limits.
- **Staff are warned** 3 days before (`business_tips_pausing`), with the date and never why; not owners, who have their own
  notice. If the owners then pick them, renew, or this is turned off, they hear their tips carry on
  (`business_tips_not_pausing`). Both wait until the owners' choice has stood for an hour. What each person was told is
  `business_members.tips_pause_warned_for`.
- **What stops:** a new tip or shift at the business for a paused person (`409 TIPS_PAUSED_HERE`). Tips already started,
  webhooks, the ledger, shares and withdrawals never read it, and their own page takes tips.
- **Off:** within 15 seconds nobody is paused. The next minute's job forgets the dates and emails the staff who had been
  told of a pause that they are back. On again, every business gets its 7 days' notice again.
- **Before rolling back to a release without this**, turn it off and let one sweep (`pro.expire`, every minute) run: the
  older release has no job to forget the dates or tell the staff they are back.
- **If the switch can't be read** nobody is paused, and the minute job does nothing until it can.
- Owners' choices are kept in `business_free_choices`, through renewals and while this is off.

### Switches with nothing built behind them (16 Nov 2026)

`team_tips` (its controller has no routes) and `business_owners` (only reported on `/health/release`; no screen or
route reads it) gate nothing yet. (`you_collect` was marked too, from its schema on 19 Nov 2026 until its last task
built it on 22 Nov 2026, and `own_checkout` until its page was built on 22 Dec 2026.) They stay in `FEATURE_SWITCHES`, so stored rows and old variables stay valid, but
the catalogue marks them `notBuilt`: `/ops/switches` lists them with a "Not built yet" tag and no "Turn on", and the
API refuses turning one on with `409 SWITCH_NOT_BUILT`, before any approval is asked and again inside the change
itself (an approval asked earlier can't turn it on either). Turning one off always works. The PR that builds the
feature removes its `notBuilt` mark.

### Live payments hold (spec 2026-12-14)

`live_payments` ("Live payments") is an emergency stop for all new money in. It is a product control, not a
regulatory approval. It replaced no variable: it is seeded **on** at the first start (and reads on while it has no
row), so shipping it changed nothing. It can only close: `PAYMENTS_LIVE_ENABLED` and `LIVE_CHECKOUT_HANDLES` still
decide whether and for which pages real money is taken (see the safety gates below).

**Who turns it:** off is one person at once (`switches.manage`, a fresh code and a Why; audited with no approver and
a note). Every owner is told at once through the lone-admin alert (`ops.acted_alone`, as when one admin changes rates
alone): an email saying who turned it off, when (Lagos time) and their Why, and a "Serious action without a second
person" issue with who and when (not the Why, which every staff member who reads issues would see). On is the serious action `feature_switch.set`: a second person when one is available; a
lone admin can still turn it on alone, with the same owner alert, as for every money switch.

**While it is off** (every copy, test providers included):

- tip quotes and new intents answer `409 TIPPING_NOT_OPEN`; tip and business staff pages read `tippingOpen: false`
  and show their "Tipping opens soon" state;
- new Pro purchases (card and balance) and Giving Pro purchases answer `404 PRO_BILLING_OFF`, and `billingOn` is
  false;
- new gift starts answer `409 GIVING_NOT_OPEN`, and the public giving page reads `takingGifts: false` with
  `paymentsHeld: true`, so it says "Paying online opens here soon." (never that the organisation isn't taking gifts);
- a retry with the same idempotency key still gets back the tip, purchase or gift it already started, with its
  checkout link, so a payment started before the hold can finish. Only a new attempt or a new partner call is refused;
- the `pro.renew` sweep starts no new charge. A charge whose answer was lost is still looked up, and sent again
  with its key only if the provider never received it.
  Once it is back on, a month whose last day fell in the hold is renewed once only if it is still in its grace at
  that moment and `pro_auto_renew` is on then (and it hasn't been renewed or replaced since). A month whose grace
  ended during the hold lapses as it would have, and is never charged later;
- the Overview says "Live payments: held. Checkout closed for everyone." The API sends the `held` state only to a web
  that asks for it (`/v1/ops/metrics/health?states=held`); an older web, which doesn't know it, is sent `closed`
  ("Live payments: off. Checkout closed."), so web and API can deploy in either order.

Never touched: webhooks, read-backs and confirmations for payments already started, refunds, withdrawals and ledger
entries. A failed switch read keeps the last value read, else closed.

### You collect: turning it on and off

`you_collect` is a money switch (spec §12, ADR-0016 **PROPOSED**). It is off by default, and it was off in every
environment when its last PR merged (22 Nov 2026); Ops → Switches says what it is now. **Production stays off until the owner turns it on**, and only after the preconditions in
[`live-activation.md`](live-activation.md#you-collect-before-the-switch-is-turned-on) are met. Nothing here is a
regulatory approval: D-04, D-06 and D-07 stay open. Who decides: the owner. A change waits for a second person when
there is one (`feature_switch.set`), like every money switch.

**Turning it on** (spec §12.4) changes who new money is collected for, not anyone already set up:

- A new sign-up is written `collect` at once: their page takes tips with no payment account, TipMe holds their share
  (`held_for_recipients`), and they add their name and bank at their first withdrawal. Sign-ups are written undecided
  instead (so direct) while a `collect_invariant_broken` issue is open.
- A recipient who never finished payment setup (no account, or onboarding not finished) is decided at their next
  quote: `collect`. One with an ACTIVE account stays `direct`, and a RESTRICTED or FAILED one stays `direct` and
  blocked, as today (ruling P22). An account whose creation outcome is unknown is left undecided (P23).
- Every quote keeps the mode it was quoted under; the switch never moves a tip already quoted.
- The recommended start: on for new sign-ups, with staff watching Ops → You collect (held money, reserve, transfers
  waiting, disputes) every day for the first two weeks, and TipMe's own balance topped up above the warning level
  first.

**Turning it off** (spec §12.5) only stops new recipients being put on it:

- New sign-ups are written undecided again, which is direct, exactly as before You collect.
- **Recipients already on `collect` keep it.** Their pages keep taking tips (held for them, as before), their held
  money still moves once they add bank details, and their refunds, disputes, holds and returns keep running: that
  money is owed. The Withdraw and Get paid screens keep showing them the You collect form.
- The `collect.transfers`, reserve and reconciliation jobs keep running with it off, and the reserve levels keep
  applying while anything is held.
- In an emergency, staff pause every collect transfer with the serious action `collect_transfers.pause` (Ops →
  You collect → Settings), and resume with `collect_transfers.resume`; that is separate from this switch.
- Switching off does not refund or move anyone's held money, and no code moves a `collect` recipient back to
  `direct` (Ops → Users shows the mode, read-only).

### You collect: trust limits (settings)

These are the `collect_settings` rows staff change in Ops → You collect → Settings (serious action `collect_settings.change`, `fees.manage`, a second person). The table is append-only; a change writes a new row. Rules, not approvals: D-04, D-06, D-07 and D-11 stay open and nothing here is identity verification.

| Setting                                                  | Default  | Bounds               | What it does                                                                                                                                                                            |
| -------------------------------------------------------- | -------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| First wait (`delayHours`)                                | 24 h     | 0 to 72 h            | The wait for a tip above the allowance, halved once per clean Lagos tip day (24, 12, 6, 3, 1, then 0). Below 1 hour is 0. At 0 there is no wait                                         |
| Allowance with no wait (`allowanceMinor`)                | ₦50,000  | ₦0 to ₦500,000       | The first tips of a recipient arrive with no wait. Counted by what supporters paid (`tips.gross_minor`), in every status, so a refund does not refill it. 0 turns the allowance off     |
| First withdrawal cap                                     | ₦50,000  | at least the minimum | Unchanged                                                                                                                                                                               |
| New-account daily limit                                  | ₦200,000 | at least the minimum | Per Lagos day, for every You collect account, until ID checks exist. The withdrawal fee counts toward it                                                                                |
| Delay applies for (days), Daily limit applies for (days) | retired  | none                 | `delayForDays` and `newDailyLimitDays` are gone from the screen and from every rule. The columns stay (the table is append-only); new rows copy the value in force and nothing reads it |

How the wait is worked out, when a tip settles:

- The tip is inside the allowance when the recipient's earlier tips plus this one stay within `allowanceMinor`: no wait. The tip that crosses the line waits in full, the clean-days wait on its whole amount.
- A clean day is a completed Lagos day with at least one settled tip to the recipient and none of these bad events: a dispute opened (whatever its outcome), a chargeback or partner refund, a staff refund, a page suspension, an account-takeover freeze of withdrawals, a staff hold on a transfer, a same-bank flag. Any of them sends the count back to day 1. Counting starts at the account's creation or the end of the day of the latest bad event, whichever is later. An anonymous report alone never resets it.
- The wait is fixed at settle time. Tips already waiting keep their time.
- **Deploying this change:** a collect settings change still waiting for a second approver at deploy time must be raised again, because its stored payload lacks `allowanceMinor`.

**Same bank account on two pages.** A match is checked when a direct page or a You collect page saves its bank account (business bank saves are not checked). The page saving the account now is held, whatever the pages' ages (owner, 5 Dec); the page that had it first is untouched, and a page re-saving an account it had first is not held. A page saved before hashing that sends its same account again counts its old bank row as its first use. Known gaps: if someone saves a creator's account before the creator does, the creator is held when they save it, until staff clear it; and a page saved before hashing that adds its account under a new destination before re-saving the old one counts as a first save. The held page: a You collect page has its shares moved to review (`same_bank`); a direct page gets a `same_bank` withdrawal hold, shown to the recipient as the usual paused withdrawals. Both open a `collect_same_bank` issue ("Bank account shared by two pages"). Only the two-person action `collect_same_bank.clear` (Ops → You collect → Transfers, `collect.manage`) releases it; closing the issue by hand returns `409 ISSUE_SAME_BANK_CLEAR`. A new third page on an already-cleared account is held again. Direct pages saved before this change are not checked until their next bank save. When a page saved before hashing saves its account again, a page that copied it meanwhile was never held, and the re-saving page is not held either: staff get a `same_bank_notice` ("Bank account shared by two pages, nothing held") naming the later page, so they can check whether it should be held. Nothing is held by a notice and it does not appear on Transfers; one person closes it with the normal Resolve. Closed, it is not opened again for that pair and account.

### Referrals: turning them on and off

`referrals` and `referral_device_match` are ordinary switches (not money), both off by default (spec
`2026-12-08-referral-links-design` §9). Nothing here is an approval: D-07 stays open and the privacy entries are
provisional until D-07 and a legal check.

- **Before `referrals`:** staff can already set up BRMs and codes in Ops → Referrals (those routes work with it off).
  Check the Referrals entries in `docs/security/privacy-register.md` and the "Referral links" section of the privacy
  page are current.
- **Turning `referrals` on:** every account gets a code and link on first view of its Referrals page; `/r/<CODE>` sets the
  `tipme_ref` cookie (30 days, first link wins); the account made at sign-in is tied to the referral; `/v1/referrals/*`
  answers instead of 404. Staff watch Ops → Referrals flags for the first week.
- **`referral_device_match` stays off in production** until the owner and a legal check say yes. It needs `referrals`
  on too. While off, no device script runs and no device mark or session hash is written. Turn it on in staging first.
- **Turning off:** `referrals` off stops new attributions and the public referral routes (the `/r` link still
  redirects, recording nothing). Existing attributions and stages stay. The daily job still deletes device marks past
  30 days and keeps moving stages whatever the switches say.
- **Settings** (tips, total, window) are changed in Ops → Referrals with `referrals.manage`. Excluding a referral or
  changing its referrer is a serious action (a second person when one exists).

### New dashboard: preview emails

The `dashboard_poster` switch has a list of preview emails under it on Ops → Switches (owner, 13 Dec 2026), so a few
people can try the new dashboard on staging while it is being built. Adding or removing one needs `switches.manage` (as
the switch), a reason and a fresh code, and is audited (`dashboard_preview.email_added` / `.email_removed`). Not money.
Emails show masked, as everywhere in Ops.

- **Switch off:** a person whose verified sign-in email is listed sees "Try the new dashboard (preview)" in today's
  dashboard (under the top bar) and in the new one's More sheet. They start on the new dashboard and can switch back and
  forth; the choice is kept per person. Everyone else sees today's dashboard and never the toggle.
- **Switch on:** everyone sees the new dashboard, as before, and nobody is offered the toggle.
- **Removing an email** takes effect on that person's next page load.
- `/health/release` still carries only the switch, never the list. The website asks `GET /v1/dashboard-preview` with a
  sealed ticket from its own HttpOnly cookie (`tipme_dashboard_preview`), since it can't read the API's session. A ticket
  lasts 30 days, is renewed on each visit, and stops working once its email is removed, even if the email is added
  again. On staging the website sends its preview key with it.
- Write the reason without the email: the reason is shown in full and kept in the audit log. Adding an address that is
  already listed is refused, so a guess at a masked address can be confirmed by staff who manage the list (accepted).

### Redesigned dashboard: the side-by-side trial

The `dashboard_redesign` switch has a "Side-by-side trial" under it on Ops → Switches (25 Dec 2026). Staff put about 20
people in two groups while the switch stays off:

- **New dashboard:** they see the redesigned dashboard from their next page load. "Use the new dashboard" is in its
  account menu and under the top bar of the old one, so they can go back and return as often as they like.
- **Old dashboard:** they keep the dashboard they have and see no toggle. The list records that they are in the
  comparison, and they get the first question card below.
- **Everyone else, every new sign-up included:** no change, and nothing says there is a trial.

Supporters and signed-out visitors see no change whoever is listed: public pages have their own switch and never read
the trial. The withdrawal PIN and Business Free's limits stay off during it, since both need the switch itself.

Every step below needs `switches.manage`, a reason and a fresh code, and is audited (`dashboard_trial.added`,
`.moved`, `.removed`). Emails show masked, so don't write the email in the reason: the reason is shown in full.

**Start it**

1. Keep `dashboard_redesign` off.
2. On Ops → Switches, under "Redesigned dashboard", type the email the person signs in with, choose the group, give a
   reason and press **Add to the trial**. Do this for each person, half in each group.
3. Check the two headings: each shows how many people are in its group.
4. Read each line. Masked emails can look the same, so the page name follows (or the entry's last six characters, for
   someone with no page). **No account with this email** means nobody signs in with it: check the spelling. In the new
   group the line also says which dashboard they are choosing now.

**Move the old group over after a week**

1. Under "Old dashboard", press **Move … to the new group…** beside a person, give a reason and press **Move**.
2. Repeat for each person. Each sees the redesigned dashboard from their next page load.

**Ask them how it went**

Home asks people on the list, in both groups, and nobody else. The card never opens by itself.

| Card                                                  | Who           | When                                                                                                                   |
| ----------------------------------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------- |
| "Is TipMe easy to use?" (3 questions)                 | Both groups   | From the day after they first open the dashboard once listed, until they answer it or press "Not now"                  |
| "You’ve tried the new and old dashboard" (1 question) | The new group | Only after the first card is answered or put away, and 7 days after they first used the new dashboard in the new group |

- There is never more than one card. Days are Lagos days, and moving someone starts their first day again. The 7 days run
  from when the person first opens the new dashboard, not from when staff added or moved them.
- The card waits while Home has a money problem to show: a payment notice, a paused or suspended account, a bank account
  to add again, or a failed withdrawal that week. Someone who hasn't added a bank account yet is asked too; the card sits
  below the notice asking for one.
- The phone app asks the same three questions on its Home, from the day after the person first opened it once listed. It
  never asks which dashboard is easier, and opening the app doesn't count as using either dashboard. (31 Dec 2026)
- **Not now**, or sending an answer, puts that card away for good on every device. Each person answers each card once.

**Read the answers.** Ops → Switches, under the list, "What people said" (`switches.manage`):

- For each dashboard: how many said Easy, Okay and Hard, and how many picked each hard thing. An answer counts under
  the dashboard that was on screen when it was sent, not under the person's group.
- "Phone app": the same counts for what people said in the app.
- "Which one is easier to use?": how many chose the new one, the old one, or the same.
- For each group on the first card, and for both groups together on the last one, three separate numbers out of how many
  people: **Answered**; **Asked, no answer** (the card was on their Home; "Not now" is here); and **Not asked yet** (not
  due, waiting behind a money or bank notice, or they haven't opened Home). The old group is never asked which one is
  easier, so until they are moved they are all "Not asked yet" there: compare the people who answered, not the total.
- Each person counts once, in the group they were asked in. Someone who was asked and then removed still counts, so the
  result stays after the trial ends.
- The comments, newest first, each with a masked email. They are people's own words: don't copy them anywhere public.

**End it**

- **To give everyone the redesign:** turn `dashboard_redesign` on. The toggle disappears for everyone. Then remove the
  people from the list, so nobody is in a trial again if the switch is ever turned off.
- **To stop without it:** press **Remove …** beside each person. They see today's dashboard from their next page load.

If someone in the new group says they still see the old dashboard, check that the listed address is the one they sign
in with, that it is verified, and that they haven't turned the toggle off.

For engineers: the website keeps a sealed ticket in its own HttpOnly cookie (`tipme_dashboard_trial`), sent to
`/dashboard` addresses only, and asks `GET /v1/dashboard-trial` with it on each load. A ticket lasts 30 days, is renewed
on each visit, is cleared on sign-out, is replaced by the person's own (or none) at sign-in, and stops working once its person is moved or removed. If
the API can't answer (or answers 429), the last answer for that ticket stands, so nobody's look changes mid-visit; a
ticket this web server has never checked draws the redesign, as it was given for that.

A move, a removal or the toggle on another device reaches an open dashboard at the next page the person opens: that page
and the frame around it change together. The page they are on stays as it is, with whatever they typed. All these checks
come from the web server's one address, so their limit is high: 3,000 a minute (`RATE_LIMIT_DASHBOARD_TRIAL_PER_MIN`).

### Giving: turning it on and off

`giving` is a money switch (plan `2026-11-26-tipme-giving-phase1`). It is off by default, **staging only, never on in
production** (owner, 23 Nov 2026). It is built (plan Task 20) and off in every environment; turning it on is the
serious action `feature_switch.set` (a reason, a fresh code and a second person when one exists). Do not turn it on
in production: staging only until O1 is answered in writing. The launch gates still open are O1 in writing, O2, the
load test and a two-person switch-on. Nothing here is an approval: D-04, D-06, D-07 and D-11 stay open.

- **Name a second holder of `giving.route`** (a second staff member) before `giving` or `giving_collect` goes on in production, so a route switch always has a second approver (owner, 11 Dec 2026).

**You collect for Giving (`giving_collect`, phase 2 slice 1).** A money switch, off by default, **staging only**: in
production it also needs the partner's written agreement on file (P2-9), and nothing in this slice turns it on there.
It is built (plan Task 7 removed the not-built mark), so staff can turn it on with a second person. It needs `giving` on. An organisation
registered while it is on starts on You collect (`giving_organisations.giving_route = 'collect'`); while it is off, on
direct. Migration 0151 moved every organisation that already existed to You collect. Each gift copies the route when it
starts, and every later step reads the gift's route, never the organisation's. Off, organisations on You collect take no
new gifts; gifts already paid are still recorded.

**Fees and fee waivers (plan Task 19, built).** The giver never pays a fee: the organisation pays TipMe's fee all-in,
out of the gift (P2-5), so the giver's summary shows the amount and a total equal to it, with no fee line (`priceGift`).
A Giving fee waiver is recorded: a gift started while a TipMe-pays Giving rule is in force stores that rule on the gift
(`fee_waiver_id`), and a repeat start keeps it. Giving rules are **kind-scope only**: an organisation-scope Giving rule
is refused. On Ops → Fees, "Who pays the fees" marks the Giving row "(not live)" and shows no monthly cost
("—"). The figure a TipMe-pays Giving rule asks staff to confirm is the last 30 days' gift fees (successful gifts), and
for a gift TipMe already covered, the partner's fee TipMe paid on it (`estimateFeeWaiverMonthlyCost`).

**Off** (the default):

- Every Giving route answers `404` exactly like an unknown path, before any session or rate-limit check
  (`GivingEnabledGuard`, first on every Giving controller): the public routes (`/v1/give/...`), a gift's receipt
  (`/v1/gifts/:id/receipt`), the organisation dashboard routes (`/v1/me/giving/...`, including images, reports and Pro),
  and the ops routes (`/v1/ops/giving...`, the Giving Pro price). So the public giving pages (`/give/...`) show the
  not-found page, the dashboard Giving screens and the ops Giving screens have no data behind them, and Individual and
  Business behave as before.
- The worker skips the Giving Pro work: the expiry sweep of Giving Pro months, the Pro reminders for Giving, and the
  Monday weekly summaries. No Giving Pro month is lapsed and no reminder or weekly summary is sent while it is off.
- **Gifts already started are still finished.** A gift that was mid-checkout when the switch went off is still read
  back, by its payment event (the pretend provider's webhook, `POST /v1/webhooks/mock`, which reads no switch) and by
  the reconcile tick in the worker's payments job. A paid one turns successful and its giver still gets the `gift_receipt` email when they left
  an address: the money was taken. Only the organisation's first-gift email (`giving_first_gift`) is skipped, and it
  is skipped **for good**: it is sent only for an organisation's first successful gift, so it never goes later.
- **Giving Pro purchases already paid are still confirmed.** The Pro payment event and the Pro reconcile read no
  switch, so a Giving Pro month someone paid for is still applied (ruling G-R45: TipMe must not hold money without
  delivering the plan).
- **The retention job still runs.** On the analytics job (daily, 01:00 Lagos) it deletes unshared receipt emails older
  than 180 days, clears the receipt link a failed gift keeps for a late payment after 7 days, and empties gift event
  payloads older than 30 days. It reads no switch: expired personal data must be deleted whether Giving is on or off.

**On:**

- The routes above answer, and the public pages, dashboard and ops screens work for organisations that exist. Staff
  review verifications and set Giving Pro's price in Ops → Giving.
- The Giving Pro jobs and weekly summaries run. The retention job runs as before.
- A giver can start and pay a gift on the pretend provider (`POST /v1/gifts`, Task 18); the receipt follows once the
  server has read the payment back.
- Money stays pretend. With a real payment provider chosen, starting a gift is refused (`GIVING_COLLECTION_NOT_CHOSEN`,
  `TODO(O1)`).

**Turning it off again** stops the API routes and the jobs above within 15 seconds (the switch is cached that long, like every switch).
The public pages may take up to about 5 minutes to follow, because the public page cache keeps a page 30 seconds
before revalidating and expires it after 300 seconds. It deletes nothing: organisations, gifts and settings stay in the database.

#### Giving routes

Phase 2 slice 2. Staff-only. Nothing here is a regulatory approval, and production stays off.

- **The default route.** New organisations start on the default route. Ops → Giving → Settings shows it. Changing it
  needs `giving.route`, a fresh code and a reason, and is audited. It is not a serious action (no second person): it
  moves no money and touches only organisations registered afterwards. While `giving_collect` is off, the card says so,
  and new organisations take the direct route.
- **An organisation's own account.** The direct route needs the organisation's own account with the payment partner. Staff with
  `giving.route` can open it from the organisation's route panel in Ops → Giving, with a reason, so a You collect
  organisation can get ready before a switch. The owner of the organisation finishes the partner's hosted set-up from
  the dashboard (**How gifts reach you**). HQ admins see its state and can press **Check again**; staff with `giving.manage` can press **Check again** on the route panel, which reads the account back and moves no money (it asks for a fresh code, as it writes what the partner says). The panel shows each
  route's account apart. Ready to take direct gifts means: the account is active, card and NGN bank transfer are both
  active, fees are collected by TipMe, and payouts are set to TipMe-controlled (manual). A live copy offers neither set-up nor
  direct gifts (`GIVING_ROUTE_UNAVAILABLE`).
- **Switching.** On the organisation's route panel, **Switch to Direct…** or **Switch to You collect…** (`giving_route.switch`,
  `giving.route`, a reason, a fresh code) is a serious action: a second approver confirms it, its
  owner is told by email and in the app, and the history keeps every switch. A gift copies its route when it starts,
  so gifts already started finish on the route they began on.
- **The refusals**, all `409`, in this order: `GIVING_ROUTE_UNCHANGED` (already on that route), `GIVING_ROUTE_UNAVAILABLE`
  (that route is not wired or switched on here), `GIVING_ROUTE_NOT_READY` (the organisation is not verified, or the new
  route's account is not ready), `GIVING_ROUTE_SWITCH_PENDING` (a switch is already waiting for its approver). A pending
  organisation cannot be switched: verify it first.
- **A lone holder acts alone, with the alert** (S12, owner decision, 11 Dec 2026). The serious-action rule stands: while
  `giving.route` is held by the owner role only, the owner switches alone, and the usual alert goes out. That is accepted
  on staging. Before `giving` or `giving_collect` goes on in production a second staff member must hold `giving.route`
  (the production checklist under "Giving: turning it on and off").
- **Money already held.** Switching to direct does not move money. Money TipMe holds for an organisation from You collect gifts
  is released by slice 3's rule (a held gift of an organisation on the direct route waits no longer), not by the
  switch itself. Direct gifts book the organisation's share as payable to it on the same ledger, and slice 3's
  withdrawals pay it out.
- **The owner's check.** `docs/runbooks/giving-direct-sandbox-check.md` (staging, the partner's sandbox, test money).

### Release day and after

1. **Nothing changes on deploy.** At start, each API and worker process writes any switch that has no row yet:
   from its old variable if that is set (`source: env`), otherwise from the code default (`source: default`). The
   first process to start wins, and the API and worker read the same values from the same file. The compose files
   still pass the old variables through for this one release, so the first start sees the server's current values.
2. **After that, the stored value wins.** A variable that is still set is ignored, and each start logs
   `feature_switch.env_ignored` naming it (never its value).
3. **Then delete the old lines** from `/srv/tipme/staging.env` and `/srv/tipme-production/production.env` once
   `/ops/switches` shows the expected values on that copy. The `.env.example` files no longer list them.
4. **Next release (follow-up):** remove the pass-through lines from `deploy/compose.*.yml` and the seed-only fields
   from the config schemas.

An unreadable switches table (an outage) never turns a feature on by itself: each process keeps the last value it
read, and before any read the code default, which is off for every money switch.

## Safety gates: stay in the environment

| Variable                                      | What it does                                                                 | Where     | Why it stays                                                                                                                                                                                                                                                                                |
| --------------------------------------------- | ---------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PAYMENTS_LIVE_ENABLED`                       | Whether checkout takes real money (bachs-live only)                          | A W P S   | The deploy script checks it together with `ALERT_WEBHOOK_URL` and compares it with what it was told to expect before any colour starts; the worker refuses to start live without the alert address. Moving it would take real money out of that check.                                      |
| `PAYMENT_PROVIDER`                            | mock, bachs-sandbox or bachs-live                                            | A W P S   | Chooses which credentials and adapter a process builds at start; production refuses mock and sandbox at start.                                                                                                                                                                              |
| `PAYMENT_WITHDRAW_ONLY_PROVIDERS`             | Providers that only pay out money already held (comma list, default empty)   | A W P S   | Which adapters a process builds beyond the active one; production refuses mock and mock_alt at start. Never set on production while only `bachs-live` exists.                                                                                                                               |
| `LIVE_CHECKOUT_HANDLES`                       | Who may take real tips while live payments are on                            | A P       | Part of the live-money gate with `PAYMENTS_LIVE_ENABLED` (live-activation runbook). A tunable, but moving it needs the owner's word (owner, 14 Nov 2026: stays).                                                                                                                            |
| `REWARD_CASH_BUDGET_MINOR_PER_MONTH`          | Monthly cash rewards budget                                                  | W P S     | Must be 0 in production until D-05; the worker refuses any other value at start.                                                                                                                                                                                                            |
| `DEPLOYMENT_MODE`, `RELEASE_KIND`, `NODE_ENV` | What this copy is (production, preview, test)                                | A W Web S | Decide what is allowed at all (mock providers, diagnostics, rehearsal settings) before anything else is read.                                                                                                                                                                               |
| `POINT_IN_TIME_RECOVERY`                      | Whether this copy keeps its own WAL and base backups                         | A S       | Describes the machine's backups; `/health/backups` and the watcher depend on it.                                                                                                                                                                                                            |
| `DIAGNOSTICS_ENABLED`                         | Development-only diagnostic routes                                           | A P S     | Mounted at start, refused in production; not a product feature.                                                                                                                                                                                                                             |
| `MAIL_DEFAULT_PROVIDER`                       | Mail provider until staff choose one in Providers                            | A W P S   | Already a fallback only: staff choose the provider in admin. The deploy refuses a missing value so production never mails a pretend inbox.                                                                                                                                                  |
| `BREVO_TRANSACTIONAL`                         | on: Brevo is offered in Providers for codes, receipts and alerts             | A W P S   | Owner, 23 Nov 2026: opt-in, off by default. Builds a provider at start, so it needs a restart; needs `BREVO_API_KEY` and `BREVO_WEBHOOK_TOKEN`. Staff still switch to Brevo by hand (a confirmed test, a reason, a fresh code); it becomes a backup only through `MAIL_FALLBACK_PROVIDERS`. |
| `MAIL_FALLBACK_PROVIDERS`                     | Automatic email failover: the backup provider(s), e.g. `brevo`; empty is off | A W P S   | Owner, 23 Nov 2026: empty by default, so nothing changes until it is set. Builds the failover group at start (a restart); a listed provider must be configured. Staff can still fix the provider or clear a trip in Providers (`admin-roles.md`, "Automatic email failover").               |
| `SITE_INDEXING`                               | Search engines may index this copy (built in: `PRODUCTION_SITE_INDEXING`)    | Web       | A staging copy must never be indexed; it is read while rendering metadata, before any API answer.                                                                                                                                                                                           |
| `NEXT_PUBLIC_PRETEND_DELIVERY`                | The pretend inbox and crash pages in a production build                      | Web       | Built into the web bundle; test copies only.                                                                                                                                                                                                                                                |
| `NEXT_PUBLIC_PREVIEW_GATE`                    | Sends credentials to the password-gated preview                              | Web       | Built into the bundle; describes the preview gateway.                                                                                                                                                                                                                                       |

### Withdraw-only providers: `PAYMENT_WITHDRAW_ONLY_PROVIDERS`

`PAYMENT_PROVIDER` stays the one active provider: new tips, withdrawals, refunds, disputes and webhooks. This setting
(a comma list, default empty, same names as `PAYMENT_PROVIDER` plus `mock_alt`) names providers that take **no new
tips** but still pay out money already held there, and still serve refunds, disputes, reconciliation and webhooks.

- **Never set on production while only `bachs-live` exists.** Production has no second provider to list; the key stays empty there.
- Startup refuses: `mock` or `mock_alt` on production; `mock_alt` outside `NODE_ENV=test` (a test-only second adapter);
  a duplicate or the active provider itself; a withdraw-only provider from the same partner as the active one in another
  environment (both Bachs names record as `bachs`, and the money tables carry no environment); each Bachs name has its
  own environment rule (`bachs-sandbox` is refused on production, `bachs-live` off it); a Bachs name without its API
  key, or (API only) its webhook secret.
- **Retiring a withdraw-only provider** (design §4): remove it from the list only once the ops screen shows no owner with
  money there and nothing open (payouts, refunds, disputes) through it for 30 days. Removing it early brings back the
  block for anyone with money there. Change the setting on the API, worker and preview together, then restart.

## Product switch that stays in the environment

| Variable               | What it does                                                           | Where | Why it stays                                                                                                                                                                                  |
| ---------------------- | ---------------------------------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LIVE_UPDATES_ENABLED` | Live updates over text/event-stream; off, the stream routes answer 204 | A P S | The owner's decision (14 Nov 2026): it is wired at process start, deciding whether each API copy opens a Redis subscriber and takes stream slots, so it stays a setting that needs a restart. |

## Display settings: moved to admin

The web app's two old settings (owner, 14 Nov 2026; on Vercel then, in the server's env file since 26 Nov 2026). Set at `/ops/switches`, under "What the web app shows",
with a reason and a fresh code (not money), audited, with history. The API serves them on its public
`/health/release` (`display`), which the web already reads; each web instance asks at most once a minute, so a
change shows within about a minute.

| Variable (old)         | Setting                | What it does                                                                        |
| ---------------------- | ---------------------- | ----------------------------------------------------------------------------------- |
| `PILOT_NOTICE`         | `pilot_notice`         | The pilot line where money moves; still shown only while payments are live          |
| `PRODUCTION_LAUNCH_AT` | `production_launch_at` | Before it, every page shows "coming soon"; none means TipMe is open (stored as UTC) |

- **Release day:** a display setting has no value until staff first set it. Until then the web keeps reading its
  own setting (the env file's line), so nothing changes on deploy. Once both are set at `/ops/switches`, delete
  the two lines from the env files.
- **If the API can't be read:** the web keeps the last value it read; with none, there is no pilot notice and no
  launch gate. That is what an unset `PILOT_NOTICE` and an unset `PRODUCTION_LAUNCH_AT` always meant.
- **The countdown check** (`tests/e2e/countdown.config.ts`, run by hand) runs the web app alone, so it starts a
  small stand-in API that answers "not set in admin", and the web keeps the run's `PRODUCTION_LAUNCH_AT`.

## Limits: set in admin

Stored with the display settings (the same table, reason, fresh code, audit and history), shown at `/ops/switches`
under "Limits". Each replaced no variable; while unset its default applies. Not served on `/health/release`.

| Setting                    | Default | Bounds      | What it does                                                                                                    |
| -------------------------- | ------- | ----------- | --------------------------------------------------------------------------------------------------------------- |
| `announcement_daily_limit` | 300     | 1 – 100,000 | Most announcement emails (tests included) queued in any 24 hours; at the limit a send pauses (`admin-roles.md`) |

## Tunables: code defaults, overridable

| Variable                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | What it does                                                                           | Where | Why it stays                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `RATE_LIMIT_*` (22: quotes, intents, handles, analytics, reports, unsubscribe, avatars, cover designs, QR art, QR thumbs, bank resolve, bank read (`RATE_LIMIT_BANK_READ_PER_MIN`, default 30 per person: collect and payout-destination reads), bank list (`RATE_LIMIT_BANK_LIST_PER_MIN`, default 60 per person: the cached bank list), business public, business note, live connect, auth, sign-in codes (`RATE_LIMIT_SIGN_IN_CODES_PER_HOUR`, default 60 per address, at most 1,000; an IPv6 /48 gets 10×), ops code, ops request, ops read, Studio drafts (`RATE_LIMIT_STUDIO_DRAFTS_PER_MIN`, default 60: saves, publishes and discards)) and `RATE_LIMIT_CODES_PER_NUMBER_PER_HOUR`, and `RATE_LIMIT_SIGN_IN_CODE_SPIKE_PER_HOUR` (default 1,000 sign-in codes an hour to addresses with no account before a staff issue opens; an alert only) | Per-address and per-person request limits                                              | A P S | Abuse protection (sign-in codes, bank look-ups). Owner, 14 Nov 2026: no deploy file names them; the code default is the value. The config keeps each as an optional override, for tests, e2e, drills and an emergency (add the line to the env file and the compose file).                                                                                                       |
| `PARTNER_QUOTE_CACHE_SECONDS`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | How long a withdrawal quote's provider answer is reused                                | A P S | As the rate limits: code default (30 s), overridable.                                                                                                                                                                                                                                                                                                                            |
| `BREVO_TRANSACTIONAL_SANDBOX`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | on: Brevo checks each code and receipt and delivers nothing                            | A W   | Code default (off), not a deploy setting, like `BREVO_SANDBOX` (announcements). Separate from it so staging can keep announcements dropped while sign-in codes really arrive. Production refuses to start with it on.                                                                                                                                                            |
| `MAIL_BREAKER_FAILURES`, `MAIL_BREAKER_WINDOW_MS`, `MAIL_BREAKER_REST_MS`, `MAIL_CODE_UNUSED_AFTER_MS`, `MAIL_CODE_WINDOW_MS`, `MAIL_CODE_MIN_SAMPLES`, `MAIL_CODE_UNUSED_RATIO`, `MAIL_CODE_TRIAL_CODES`, `MAIL_RESEND_WINDOW_MS`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Automatic email failover's numbers                                                     | A W   | Code defaults (owner, 23 Nov 2026): 3 send failures in 300000 ms rest a provider for 900000 ms; a code unused after 180000 ms counts as unused; at least 5 addresses given codes in 600000 ms with 0.6 of them using none rest it; 3 trial codes; an unused code asked for again within 600000 ms goes through the other provider. Read only with `MAIL_FALLBACK_PROVIDERS` set. |
| `LIVE_MAX_STREAMS`, `LIVE_HEARTBEAT_MS`, `LIVE_TIP_LIFETIME_MS`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Open streams per API process; the stream's heartbeat; a receipt stream's life (15 min) | A P S | Per-process capacity, sized to the machine.                                                                                                                                                                                                                                                                                                                                      |
| `BACHS_RESERVE_ALERT_MINOR`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | When the payment reserve counts as low                                                 | W P S | Set in code (₦1,000). The Compose file does not pass it, so a value on the server is ignored.                                                                                                                                                                                                                                                                                    |
| `RECONCILE_INTERVAL_MS`, `RECONCILE_MIN_AGE_MS`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | How often and how late the worker asks about unconfirmed tips                          | W P S | Worker timing, read when its loops start.                                                                                                                                                                                                                                                                                                                                        |
| `SHUTDOWN_DRAIN_MS`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | How long a stopping API copy drains                                                    | A P S | Tied to the edge's health-check timing.                                                                                                                                                                                                                                                                                                                                          |
| `BACKUP_RETAIN`, `BASE_BACKUPS`, `BASE_BACKUP_RETAIN`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Staging backups kept                                                                   | S     | Read by the backup loop, which has no admin.                                                                                                                                                                                                                                                                                                                                     |
| `MAIL_FROM_DOMAIN`, `MAIL_FROM_ADDRESS`, `MAIL_FROM_NAME`, `MAIL_REPLY_TO`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Mail senders                                                                           | W P S | Must match domains verified at the mail provider; a typo stops mail.                                                                                                                                                                                                                                                                                                             |

## Infrastructure: stays

| Variable                                                                                                                                                                                                                                              | What it does                                                 | Where       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ----------- |
| `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `DATABASE_ADMIN_URL`                                                                                                                                                                                        | Database roles (the URLs carry passwords: also secrets)      | A W P S     |
| `DATABASE_POOL_MAX`, `WORKER_DATABASE_POOL_MAX`, `DATABASE_POOL_CONNECT_TIMEOUT_MS`, `DATABASE_BUDGET_MARGIN`, `DATABASE_BUDGET_API_PROCESSES`, `DATABASE_BUDGET_WORKER_PROCESSES`, `DATABASE_BUDGET_FIXED_CONNECTIONS`, `DATABASE_BUDGET_REFRESH_MS` | Connection budget                                            | A W P S     |
| `REDIS_URL`, `QUEUE_PREFIX`                                                                                                                                                                                                                           | Redis and the queue/key namespace                            | A W P S     |
| `HOST`, `PORT`, `TRUST_PROXY_HOPS`, `API_HOST`, `ACME_EMAIL`, `HEALTH_BASE_URL`                                                                                                                                                                       | Listening and the edge                                       | A P S       |
| `WEB_ORIGIN`, `API_ORIGIN`, `WEB_REVALIDATE_URL`, `PREVIEW_COOKIE_DOMAIN`, `SITE_URL`, `NEXT_PUBLIC_API_ORIGIN`, `API_INTERNAL_ORIGIN`                                                                                                                | Origins and addresses                                        | A W Web P S |
| `TIPME_HOME`, `TIPME_VERSION`, `TIPME_BLUE_VERSION`, `TIPME_GREEN_VERSION`, `GIT_SHA`, `TIPME_BUILD_VERSION`, `TIPME_BACKUP_DIR`, `TIPME_OFFSITE_ENV_FILE`, `PG_ARCHIVE_MODE`, `PG_ARCHIVE_TIMEOUT`                                                   | Deploy paths and versions                                    | A W Web P S |
| `MIGRATE_CONFIRM_DATABASE`, `MIGRATE_BACKUP_DONE`                                                                                                                                                                                                     | Migration guards (the deploy script sets them)               | P S         |
| `LOG_LEVEL`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_TRACES_SAMPLER_RATIO`, `API_METRICS_PORT`, `WORKER_METRICS_PORT`, `OPS_TRACE_URL_TEMPLATE`, `SENTRY_ENVIRONMENT`, `NEXT_PUBLIC_SENTRY_ENVIRONMENT`                                                  | Observability                                                | A W Web P S |
| `SES_REGION`, `ZEPTOMAIL_API_BASE`, `ZEPTOMAIL_BOUNCE_ADDRESS`, `SES_CONFIGURATION_SET`, `SES_CONFIGURATION_SET_UNTRACKED`, `SES_SNS_TOPIC_ARN`, `BACHS_PLATFORM_ORGANIZATION_ID`, `R2_ACCOUNT_ID`, `R2_BUCKET`                                       | Provider account identifiers (configured with their secrets) | A W P S     |
| `MAIL_PRETEND_DOMAINS`, `TRACE_PROBE_TEST_DELAY_MS`, `TURNSTILE_VERIFY_URL` (local and CI tests; refused on any deployed copy)                                                                                                                        | Test copies only                                             | A W S       |
| `NEXT_RUNTIME`, `TIPME_BUILD_VERSION` (the deployed sha, a build arg)                                                                                                                                                                                 | Set by Next.js and Vercel                                    | Web         |

## Secrets: stay

`STATUS_TOKEN_SECRET`, `AUTH_CODE_SECRET`, `WEB_REVALIDATE_SECRET`, `OPS_TOTP_KEY`, `MAIL_SEAL_KEY`,
`CHANGELOG_SIGNING_SECRET`, `RELEASE_CHECK_TOKEN`, `PREVIEW_PASSWORD`, `MOCK_PROVIDER_WEBHOOK_SECRET`,
`BACHS_SANDBOX_API_KEY`, `BACHS_LIVE_API_KEY`, `BACHS_WEBHOOK_SECRET`, `BACHS_PREVIOUS_WEBHOOK_SECRET`,
`BACHS_LIVE_WEBHOOK_SECRET`, `BACHS_LIVE_PREVIOUS_WEBHOOK_SECRET`, `ZEPTOMAIL_API_KEY`, `ZEPTOMAIL_WEBHOOK_KEY`,
`TURNSTILE_SECRET_KEY` (its public half, `TURNSTILE_SITE_KEY`, sits beside it),
`BREVO_API_KEY`, `BREVO_WEBHOOK_TOKEN` (announcements, and codes with `BREVO_TRANSACTIONAL=on`),
`SES_ACCESS_KEY_ID`, `SES_SECRET_ACCESS_KEY`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `SENTRY_DSN`,
`NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `ALERT_WEBHOOK_URL` (the address is the credential), `BACKUP_KEY`,
`POSTGRES_PASSWORD`, `POSTGRES_RUNTIME_PASSWORD`, `POSTGRES_MIGRATOR_PASSWORD`, `POSTGRES_BACKUP_PASSWORD`.

## Counts

A snapshot from 14 Nov 2026, kept as the record of that change; newer switches have no variable. Counted on `dev` at 0a490475 (the two variables of open PRs are not on `dev`, so not counted).

| Class              | Variables                                                                   |
| ------------------ | --------------------------------------------------------------------------- |
| Secret             | 30                                                                          |
| Infrastructure     | 60                                                                          |
| Safety gate        | 13                                                                          |
| Product switch     | 11 (10 moved, `LIVE_UPDATES_ENABLED` stays); plus 2 registered for open PRs |
| Display setting    | 2 (both moved)                                                              |
| Tunable            | 34 (22 now code defaults only: 20 rate limits and 2 money tunables)         |
| **Total distinct** | **150**                                                                     |

| Deploy file                    | `dev` | After this change             | After the follow-up |
| ------------------------------ | ----- | ----------------------------- | ------------------- |
| `production.env.example` lines | 100   | 68                            | 68                  |
| `staging.env.example` lines    | 64    | 53                            | 53                  |
| `compose.production.yml` names | 99    | 77                            | 67                  |
| `compose.staging.yml` names    | 110   | 88                            | 78                  |
| Vercel (web) settings          | –     | 2 to delete once set in admin | –                   |

## The owner's answers (14 Nov 2026, on #216)

1. **Live updates** (`LIVE_UPDATES_ENABLED`) stays in the environment: it is wired at process start.
2. **The pilot notice and the launch time** move to admin as display settings (above), read by the web through
   `/health/release`, with the fallback above.
3. **`LIVE_CHECKOUT_HANDLES`** stays in the environment, next to `PAYMENTS_LIVE_ENABLED`.
4. **Rate limits and money tunables** leave the deploy files: the code defaults are the values, and the config
   keeps them as optional overrides for tests and emergencies.
5. **Team tips** is a money switch (a second person approves).

## Plan fees: TipMe's share per tip (owner, 18 Nov 2026)

Not a switch: two rates in basis points, Free and Pro, at `/ops/plan-fees` (table `plan_fee_rates`, append-only
history, read on every quote, no cache). They started at Free 500 (5%) and Pro 300 (3%), seeded by migration
`0118_plan_fee_rates` with a system audit row; with no row the coded defaults (`DEFAULT_PLAN_FEE_RATES`, the
same numbers) apply. A change is the serious action `plan_fees.change` (permission `fees.manage`, a reason, a
fresh code and a second person when one exists), audited as `plan_fees.changed` with from, to and approver. It
applies to new quotes only: a quote already shown keeps the fee it recorded, and paid tips and the ledger are
never touched. Bounds: whole basis points 200 to 1000 (2% to 10%) on each plan, and Pro never above Free (`PLAN_FEE_MIN_BPS`; it was 150 until 26 Nov 2026, and a lower rate stored before then still applies until it is changed);
a move of more than 200 bps on either plan needs the explicit confirm (`confirmLargeChange` in the request, a
ticked box on the screen). Migration `0118` also cleared per-page deals no longer below the new rate (Free 500 and
up, Pro 300 and up), one `fee.capped` audit row each. A per-page fee staff set
(`fee.change`, ADR-0014) still wins below the plan's rate. Each personal withdrawal pays the partner's ₦50 from the amount,
unless an unused top-up or a fee waiver covers it (owner, 25 Nov 2026). Business tips use the staff member's own plan rate:
there is no separate business per-tip rate.

## Fee waivers: who pays the fees (spec 2026-11-23)

Not a switch: rules in `fee_waivers` (append-only history, read on every tip quote and every withdrawal
request, no cache). Each rule names a scope (a whole kind of account, or one account), a kind (`individual`,
`business`, `giving`), a fee (`tip` or `withdrawal`) and who pays:

- `tipme`: TipMe pays that fee. A waived tip is priced with no TipMe fee; a waived withdrawal is sent whole,
  with the fee topped up from the platform payment reserve, as for an unused top-up today.
- `account`: the normal rules. On one account it opts that account out of a kind-wide waiver.
- `inherit` (account rules only): the account follows its kind's rule.

An account rule other than `inherit` beats its kind's rule. With neither, today's rules apply: the plan rate
for tips (with any per-page rate and fee-free credits), and for withdrawals the person or business pays the fee on every withdrawal (profit guards, owner
25 Nov 2026) unless an unused top-up pays it. A rule may have an end date (within 24 months). A newer row for the same key replaces the older one from its start. Rows are never
edited. A change is the serious action `fee_waiver.set` (permission `fees.manage`, a reason, a fresh code and a
second person when one exists), audited with before and after. A kind-wide TipMe-pays rule asks the approver to
confirm its estimated monthly cost.

What is recorded:

- A tip quote records the rule (`tip_quotes.fee_waiver_id`) and keeps its terms if the rule ends before payment.
- A withdrawal records it on every part (`payouts.fee_waiver_id`). `waived_fee_minor` holds the one fee the
  account would have paid; it is 0 when TipMe was paying anyway (an unused top-up).

**The `business_payout_fee_absorbed` switch is retired.** Migration `0131_fee_waiver_carry_over` wrote one kind
rule (`business`, `withdrawal`, reason "Carried over from the switch") matching the switch's stored value: TipMe
pays if it was on, the business pays otherwise. It has a system audit row. The switch has left `/ops/switches`;
its stored row stays and nothing reads it, and `BUSINESS_PAYOUT_FEE_ABSORBED` seeds nothing.

**Before approving a kind-wide tip waiver, fund TipMe's balance at the partner** (§5). The processing on a
waived tip is charged to TipMe's own balance there. If that balance can't cover it, the partner may charge the
recipient instead (ADR-0004). While the active provider's latest reserve reading is low (payments) or
critical (You collect), new quotes ignore tip waivers and price normally until it recovers. Withdrawal waivers
are not paused.

## Card costs: when card is offered (owner, 26 Nov 2026)

Not a switch: three figures on the Plan fees page (`/ops/plan-fees`, section "Card costs"; `GET`/`POST
/v1/ops/card-costs`), stored in `card_cost_settings` (append-only history, migration `0129_card_cost_settings`,
no seed). With no row the coded defaults apply (`DEFAULT_CARD_COST`): card fee 2% (200 bps), 3D Secure fixed
cost ₦45 and margin ₦15. A tip checkout offers card only when TipMe's share of that tip covers card fee × amount +
fixed cost + margin; bank transfer is always offered, and Pro subscription checkouts keep both. The screen shows,
from the plan rates in force, the tip amount from which each plan offers card: the smallest whole naira from
which every whole-naira tip offers card, with TipMe's share priced exactly as the quote prices it (rounded half
up to the kobo; `cardOfferedFromNaira` in `@tipme/domain`). With the defaults: Free from ₦2,000, Pro from ₦6,000.
A change is the serious action `card_costs.change` (permission `fees.manage`,
a reason, a fresh code and a second person when one exists; a lone admin acts alone with the alert to owners),
audited as `card_costs.changed` with from, to and approver. Bounds: rate 0 to 10000 bps, amounts 0 or more, in
kobo; the cost already in force is refused. Checkouts read it as it was when the tip was quoted
(`cardCostAt(db, quote.createdAt)`, never cached), so a change applies to tips quoted after it. Change it when the
partner's card price or the exchange rate moves.

## Giving fees and limits (Giving slice 3a)

Staff settings for TipMe Giving, under permission `giving.fees`, behind the `giving` switch (404 when off).
Screens: Ops → Giving → Fees and Limits (`/ops/giving/fees`, `/ops/giving/limits`); an organisation's own fee
is on its page, in the Money panel (`/ops/giving/organisations/:id`). **Every change needs a second person**:
each is a serious action (a reason of 10 to 500 characters, a fresh code, another holder of `giving.fees`
approves in Approvals; a lone admin acts alone and the alert says so), audited. A change applies to gifts
that start or settle after it; a gift keeps the fee it started with. A change that is already in force is
refused. Reading needs no fresh code.

- **Gift fee per plan** (`giving_fees.change`; `GET`/`POST /v1/ops/giving/fees`; table `giving_fee_rates`,
  append-only history). What TipMe keeps of each gift, payment processing included: Free and Pro, each 150 to
  1000 basis points (1.5% to 10%). With no row the coded defaults apply: Free 3%, Pro 2.5%.
- **An organisation's own fee** (`giving_fee.set`; `POST /v1/ops/giving/organisations/:id/fee`;
  `giving_organisations.custom_fee_bps`). 150 to 1000 basis points; it overrides the plan rate on Free and Pro
  alike. Clearing it (set `null`) returns the organisation to the plan rate. Staff who are also admins of that
  organisation can't ask for its fee.
- **Limits** (`giving_limits.change`; `GET`/`POST /v1/ops/giving/limits`; table `giving_limit_settings`,
  append-only history). Four values, set together: the daily withdrawal limit (₦10,000 to ₦50,000,000, per
  organisation); the first withdrawal limit (from the minimum withdrawal up to the daily limit); the allowance
  with no wait (the first gifts an organisation receives arrive with no wait; 0 turns it off); and the release
  wait (0 to 168 hours, halved for each clean gift day). Defaults with no row: daily ₦2,000,000, first
  withdrawal ₦500,000, allowance ₦200,000, wait 24 hours.
- **A business's daily withdrawal limit** (28 Dec 2026) is ₦2,000,000 per Lagos day, in code
  (`BUSINESS_DAILY_LIMIT_MINOR`), not a setting. Staff give one business a higher limit from its page under
  Businesses (`business.daily_limit`, `admin-roles.md`). No switch.
- **Money panel** (`GET /v1/ops/giving/organisations/:id/money`, `giving.manage`). Read-only: the fee in force,
  each partner account apart (kind, status, last six of the reference, balance read from the partner, or
  "couldn't be read"), the bank (name, last four, name-check state), what TipMe holds for the organisation
  (`held_for_recipients`) and owes it (`organisation_payable`), and the release wait a gift settling now would get.
