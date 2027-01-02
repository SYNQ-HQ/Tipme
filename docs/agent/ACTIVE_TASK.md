# Current task: Transactions, and one person's money, in Ops (2 January 2027)

- The owner approved review board batch 54. Branch `feat/ops-transactions`, on top of `feat/bank-saved-in-naira`; not merged until the owner says so.
- **Ops → Transactions**: every tip, withdrawal, refund and Pro payment, newest first, with search and filters kept in the address. For `search.view`.
- **Their money**, from People, a business or a transaction: whether they can withdraw and why, where it all went, and whether our payment partner shows the same amount. For `private.view`.
- Reading only, and every read is in the audit log. The refund and freeze buttons are the ones that already existed.
- No switch and no migration. It follows whichever look Ops is in.
- Left out: Pro sold by a phone's store, and money over time (not approved yet).

# Earlier task: every bank saved in naira (2 January 2027)

- The owner asked for it. Branch `feat/bank-saved-in-naira` from `dev` (after #717). Not merged until the owner says so.
- TipMe asks for naira and now reads what the partner saved. Another currency is corrected at once, as a bank is added and again just before a withdrawal.
- One that can't be corrected isn't added: the person is told then, and staff get a `bank_not_in_naira` issue. A withdrawal to one fails with nothing sent, and the money goes back.
- No switch and no new screen. One migration, 0208: a new kind of staff issue.

# Earlier task: the money on an older account (1 January 2027)

- The owner asked for the people who have had tips to move to You collect too, with their old balance. Branch `feat/collect-moves-old-money` from `dev` (after #714). Not merged until the owner says so.
- The old balance goes to TipMe's account at the partner and then to the person's new one, by itself. ADR-0016's second amendment has the rules.
- Behind `collect_move_balances`, off, which needs `collect_moves`. One migration, 0207.
- No new screens or words, on the website or in the phone apps: the owner dropped review board batch 53, because "Arriving" and the offer's own page already say enough.
- What is left: the owner's sandbox check (`docs/runbooks/old-money-sandbox-check.md`), before the switch goes on where payments are real.

# Earlier task: the phone apps are coming, on the website (1 January 2027)

- The owner approved option B of review board batch 52. Branch `feat/apps-coming-soon` from `dev` (after #713). Not merged until the owner says so.
- A card on Home above "Get your link.", and a line in the footer of Home and the website pages. No date, store badge or button until there is an app to get.
- The footer names SYNQ REPUBLIC LIMITED. Both footers say 2027.
- The pictures are the real apps with made-up people. They live in `public/brand`, one of the folders the staging password page lets through.
- No switch: it is words and two pictures. No server change.

# Earlier task: moving older accounts to You collect (1 January 2027)

- The owner approved review board batch 50. Branch `feat/collect-moves` from `dev` (after #709), server and website together. Not merged until the owner says so.
- Two staff offer a move to someone whose own account never took a tip; the person accepts by adding a bank. ADR-0016's amendment has the rules.
- Behind `collect_moves`, off. One migration, 0206, which adds a table and lets an archived account name a move.
- The person sees a card on Home and the page `/dashboard/collecting`; staff see **Ops → Older accounts**. The redesigned dashboard only.
- What is left: the phone apps, and people who have had tips.

# Earlier task: a new name for a business (1 January 2027)

- The last pull request of review board batch 49. Branch `feat/business-names`, on top of `feat/business-prints`; not merged until the owner says so.
- **Change name**, in a verified business's Details, for owners on Business Pro. Staff approve it with a second person or refuse it with a reason, on the business's page in Ops (ADR-0030). Three a year.
- Behind `business_pro_extras`, off. One migration, 0205, which adds a table and widens two lists of kinds.
- The phone apps have none of batch 49's screens yet.

# Earlier task: more for a business to print (1 January 2027)

- The fourth pull request of review board batch 49. Branch `feat/business-prints`, on top of `feat/business-look`; not merged until the owner says so.
- **Print your codes** gains a folding table card (A4), six stickers on A4, and the business's own colour. On Free they are an example. **The plan page** lists the extras that are built.
- Behind `business_pro_extras`, off. No migration.

# Earlier task: a business's own look for customers (1 January 2027)

- The third pull request of review board batch 49. Branch `feat/business-look`, on top of `feat/business-accountant`; not merged until the owner says so.
- **Customers' page** on a business's page, for owners: a cover, one of six colours, a welcome, and each place's photo and hours. Customers see them at `/b/<business>` and `/b/<business>/<place>` (ADR-0029).
- Behind `business_pro_extras`, off. One migration, 0204, which only adds tables.

# Earlier task: an accountant for a business (1 January 2027)

- The second pull request of review board batch 49. Branch `feat/business-accountant`, on top of `feat/business-reports`; not merged until the owner says so.
- **Your accountant**, in Reports: an owner names one email. That person gets a link each month and opens the reports with a code sent to them. They have no TipMe account and see nothing else (ADR-0028).
- Behind `business_pro_extras`, off. One migration, 0203, which only adds tables and a code purpose.
- Before the switch goes on: the Privacy page must cover the accountant's email.

# Earlier task: Business Pro's monthly reports (1 January 2027)

- The owner approved review board batch 49 and asked for it to be built. Branch `feat/business-reports` from `dev` (after #702). This is the first of its pull requests; not merged until the owner says so.
- **Reports** on a business's page: a month, three months or a year, each place, the busiest hours, what customers praised, and how many tips each person got. Saved as a PDF or a spreadsheet. An email on the 1st, which an owner can turn off.
- Behind `business_pro_extras`, off. One migration, 0202, which only adds. The redesigned dashboard only.
- Amounts come only from the week page's own (ADR-0027).

# Earlier task: a lock for the website (31 December 2026)

- The owner approved the drawing (review board, batch 48) and asked for it to be built and left as a pull request. Branch `feat/website-lock` from `dev` (after #700). Merged into `dev` as #702; not released.
- A browser can lock when it is left for 15 minutes; the withdrawal PIN or an emailed code opens it (ADR-0026). The server holds it. Behind `browser_lock`, off.
- One migration, 0201, which only adds.
- What is left: a try on a real phone's browser, and turning the switch on.

# Earlier task: tips from abroad (31 December 2026)

- Branch `feat/tips-from-abroad` from `dev`, with the screens (`feat/tips-from-abroad-web`) joined in. One pull request into `dev`; not merged until the owner says so. The owner asked for it and approved the board. A supporter pays by card in dollars; the creator is always owed naira. Design: `docs/superpowers/specs/2026-12-28-tips-from-abroad-design.md`; ADR-0018. Migrations 0199 and 0200. Switch `dollar_tips`, off, and refused wherever payments are real.
- Built: the tip page, payment page and receipt in dollars, From abroad in Tips and One tip, Dollar tips in Ops, and the books, refunds and disputes behind them. The worker exchanges the dollars into naira once an hour (31 December 2026).
- What is left: the owner's sandbox check (`docs/runbooks/abroad-sandbox-check.md`, now with the exchange), and the design's last section before the switch goes on where payments are real.

# Earlier task: a lock for the phone apps (31 December 2026)

- The owner approved the drawings (review board, batch 48) and asked for the lock to be built in the iPhone, iPad and Android apps the same day. Branch `feat/app-lock`, from `dev` after #694. The owner asked for it to be pushed, and merged into `dev` once the checks pass, the same day. Not a release.
- **An app PIN of six digits**, kept on the phone only, with Face ID or a fingerprint beside it if wanted (ADR-0025). Off until someone turns it on. No server change, no switch, no migration.
- Not on the drawings, and needed: changing the PIN or turning the lock off asks for the PIN first.
- In the same branch, Android's keyboard: a newer keyboard library (1.25.1); a page's button that stayed behind the number pad, or up in the middle of the page, after the lock, a question or a sheet had closed; and sheets that stayed behind the keyboard.
- The clock over Android's locked page was sometimes white on white: fixed (#701, in `dev`).
- What is left: lying down on an iPad, and a real iPhone and iPad, are not tried yet.
- Not in it: the website's lock (above).

# Earlier task: the Android app, drawn for Android, and what the apps still lacked (31 December 2026)

- The owner approved every Android phone and tablet screen on the review board (batches 31 to 41) and the order to build them in. Branch `feat/android-look` from `dev` (after #693), one pull request into `dev`. The owner asked for it to be merged once the checks pass. Not a release.
- **Android** has its own look on phones and tablets, with widgets, choices when the icon is held, and a fingerprint or a face for withdrawals. Both phones now share one set of screens (ADR-0024).
- **Look** (light, dark or as the phone) in both apps; saved files go to Downloads on Android.
- **Pictures** when a business or an organisation is added, and Campaigns in Settings, on the website and in both apps (batch 45).
- **What the apps lacked** (batch 46): the end of sign-up, a campaign's own page, the tip button's QR code, "Is TipMe easy to use?", and on the website changing a link's address.
- **Suggesting Pro** (batch 42), on the website and in both apps. Behind `pro_suggestions`, off.
- Two migrations, both only adding: 0197 (what a person answered to a suggestion) and 0198 (when a person first opened the app).
- What is left: the rest of the tries on a real Android phone, tablet, iPhone and iPad; photos of the Pro cards beside their drawings. Not in it: the "Update TipMe" pages (batch 43), which are drawn and not approved.

# Earlier task: a business's week by day and its withdrawals, on the website (30 December 2026)

- The owner approved both drawings (review board, batch 30) the same day. Branch `feat/business-money-web` from `dev` (after #692). Merged into `dev` as #693 on 30 December; not released.
- **This week** has a bar for each day; pressing one shows its own amount. A business with several places sees them in "All places", one with a single place in that place's week.
- **Money** lists the business's withdrawals, each opening its own sheet. Owners only, as the rest of Money.
- Only the redesigned dashboard (`dashboard_redesign`). No new route, migration or switch: both reads came with #692.

# Earlier task: Escape, a business's withdrawals and days, Face ID, widgets (30 December 2026)

- The owner asked for these four the same day. Branch `feat/sheet-escape` from `dev` (after #691). Merged into `dev` as #692 on 30 December; not released.
- **Escape** closes a sheet, a step or the full-screen code, as its cross or back button does.
- **A business's withdrawals and its days**, in the iPhone and iPad app: one new route (`GET /v1/me/businesses/:id/withdrawals`, owners only) and `days` on the business week. No migration, no switch.
- **Face ID in the withdrawal PIN's place** (ADR-0022). The server is unchanged: the phone keeps the PIN and sends it as if typed.
- **Three widgets** (ADR-0023): today, the QR code, the newest note. No server change.
- Not asked for: the choices when the icon is held, and the Lock Screen look.
- What is left: a try of Face ID and the widgets on a real iPhone; a shared group and a second app ID in Apple's account before the app can go to the store.

# Earlier task: the app on the iPad (30 December 2026)

- The owner approved every iPad screen on the review board (batches 27 to 29) and the order to build them in. Branch `feat/ipad-look` from `dev` (after #690). Merged into `dev` as #691 on 30 December; not released.
- All seven steps are built: the frame; every day; codes and money; page and account; opening; Business, Giving and Developers; keyboard, pointer and menu bar. The iPhone and Android look as before, and the server, database and website don't change. No switch, no migration.
- Left out then, and built since (above): a list of a business's past withdrawals, and a business's money day by day.
- Also in the branch: a login with only a business can open its account in the app, on both phones.
- What is left: a try on a real iPad with a keyboard and a trackpad.

# Earlier task: the iPhone app, drawn for iPhone (29 December 2026)

- The owner approved every iPhone screen on the review board (batches 20 to 26) and asked for them to be built, iPhone only, no iPad. Branch `feat/iphone-look` on top of `feat/app-links`, with `dev` merged in. Merged into `dev` as #690 on 30 December; not released.
- Each screen gets its own iPhone file (`*.ios.tsx`). Android keeps today's look and the website doesn't change. The rules underneath (fees, limits, PINs, withdrawals) are the website's own, as before.
- Built so far: the shared parts; the opening, sign-up, signing in, claiming and getting back in; Home with its withdrawals; Tips, one tip, Search and reporting a note; Withdraw with the bank, the PIN and what came of it; QR, Page, Design, Campaigns, Print and the tip button for a website; Earnings with its weeks, months and years; Notifications; and Account with everything in it (bank, plan, sign-in and security, data, help, referrals, places you work).
- Order: shared parts; opening and sign-up; Home, Tips and Withdraw; QR, Page and campaigns; Earnings and Account; Business, Giving, Developers. All of it is built (30 December 2026).
- Left out: the drawn switch "Show this note on my page" (nothing on the server shares one note), and the drawn 24-hour wait after a person changes bank (the server has it for a business or an organisation only); a campaign's own Tip button words (no such setting); the conversation behind a message to support (the server keeps its topic, day and state only).
- Developers differs from its drawings where the real thing does: a signing secret can't be shown twice, so a new one is made; "25 people can connect it" isn't a rule, so the page says who can; an app is deleted after the drawn question, without typing its name.
- Not in it: quick actions and the Lock Screen look, which need their own yes.
- The merge renumbered this branch's migrations: 0195 (Pro through the stores) and 0196 (phone notifications).

# Current task: the phone app without its demo (29 December 2026)

- The owner asked for the demo ("Look around first") to go. Done on `feat/app-links`, committed on this Mac only: not pushed, merged or released. ADR-0018, item 8. Still to decide with the owner: a test account the stores' reviewers can open.

# Current task: notifications on the phone (28 December 2026)

- The owner asked for four the same day (ADR-0020). Branch `feat/phone-notifications` on top of `feat/store-pro`; one draft PR into that branch. Not merged, released or switched on. Migration 0196; switch `phone_alerts`, off.
- Links that open the app, asked for the same day (ADR-0021). Branch `feat/app-links` on top of `feat/phone-notifications`; one draft PR into that branch. Off until `APP_LINKS_APPLE_TEAM_ID` and `APP_LINKS_ANDROID_CERTS` are set.

# Current task: Pro sold in the phone app (28 December 2026)

- The owner decided it the same day (ADR-0019). Branch `feat/store-pro` on top of `feat/mobile-app`; one draft PR into that branch. Not merged, released or switched on. Migration 0195; switch `pro_store_sales`, off.

# Current task: the phone app (28 December 2026)

- The owner asked, in one message, for the full app in React Native in the new dashboard's style, built in one long session: everything a person does on the dashboard, in Giving, in a business and in their work, with the admin side left on the web, Liquid Glass on iPhones that have it and each phone's own newer features. It is left for review: not merged, not released, nothing switched on.
- Branch `feat/mobile-app` from `dev`, one draft PR. Rules: `apps/mobile/AGENTS.md`. Decision and what is open: `docs/adr/ADR-0018-phone-app.md`.

# Current task: the release of 29 December 2026

- Branch `release/2026-12-29`; one PR into `main`. The owner asked for it and merges it. No switch is turned on. Migrations 0189 to 0194.

# Earlier task: gifts on our own payment page, invites, and fewer words (28 December 2026)

- Three PRs into `dev`, in this order; the owner approved merging each once its checks pass.
- `feat/gift-own-page`: a gift is paid on our own page. Switch `own_checkout_gifts`, off. No migration.
- `feat/tip-invites`: a supporter invites someone who isn't on TipMe. Switch `tip_invites`, off. Migration 0191.
- `fix/fewer-words`: five lines that repeated what the screen already says come off the tip, giving, payment and one tip screens. No switch, no migration, no money rule.

# Earlier task: what a day of testing found (28 December 2026)

- Branch `fix/testing-findings` from `dev`; one PR into `dev`. The owner asked for the fixes, and decided against a largest tip. Web only: no migration, no switch, no money rule.

# Current task: My QR holds still while its designs arrive (28 December 2026)

- Branch `fix/my-qr-jump` from `dev`; one PR into `dev`. The owner asked for it, in every look of My QR. No migration, no switch, no change to what a design costs or who may use it.

# Current task: a daily withdrawal limit for businesses (28 December 2026)

- Branch `feat/business-daily-limit`, on top of `fix/giving-owner-closing`; not merged. The owner decided it: ₦2,000,000 a Lagos day, and staff can raise it for one business in Ops. Migration 0190; no switch.

# Current task: a Giving organisation's owner closes their account once its money is out (28 December 2026)

- Branch `fix/giving-owner-closing`, on top of `fix/money-edges`; not merged. The owner decided it: closing waits while the organisation has money in it, or on its way to it or its bank. After that its giving page takes no gifts. No migration, no switch.

# Current task: money that is still moving (28 December 2026)

- Branch `fix/money-edges`, on top of `fix/server-watch`; one PR into `dev`. No migration, no new switch.
- Closing an account waits for payments and withdrawals still under way; every payment page asks for 30 minutes and an unpaid tip ends only after it; a failure reported for a paid withdrawal opens one issue; a half-made Pro purchase is checked and ends like any other.

# Current task: watching the servers, and jobs that were missed (28 December 2026)

- Branch `fix/server-watch` from `dev`; one draft PR into `dev`, approved by the owner as a draft, not merged or deployed. No migration, no new switch.
- The one-minute check also asks about the database, the queue and the workers; staff get one Slack line when a money issue opens; the payment safety check runs one at a time and carries on past a failed step; weekly, monthly and nightly jobs missed while the workers were down run when they start.

# Current task: four chance failures, the bank details list, and approving your own switch (28 December 2026)

- Branch `fix/small-fixes`, on top of #663; one PR into `dev`, not merged. The owner asked for each. No migration, no new route, no permission change.
- A plan only, nothing built: `docs/superpowers/specs/2026-12-28-abroad-invites-gift-page-plan.md`. It has four decisions for the owner.

# Current task: docs that match the product (28 December 2026)

- Branch `docs/refresh-28-dec` from `dev`; one draft PR into `dev`, not merged. The public guides, the runbooks, the architecture, security and decision pages, checked against the code. No product behaviour changes, except that a changelog note saying only "None." is now left out of What's new.
- Branch `fix/coming-soon` from `dev`; a second draft PR: words that promised something not built, or called something live "coming soon".

# Current task: an invite link asks before it is remembered (27 December 2026)

- Branch `feat/invite-link-asks` from `dev`; merged into `dev`. The owner approved the drawing (review board, batch 16) and said to build it. Behind `public_redesign`; no migration.

# Current task: what a refund gives back, said before paying (27 December 2026)

- Branch `feat/refund-line` from `dev`; merged into `dev`. The owner approved the drawing (review board, batch 16) and said to build it. Behind `public_redesign`; no migration, no money rule.

# Current task: the website, the tip card and the admin, redesigned (27 December 2026)

- The owner asked for these to be built and drawn in one long session and kept for review: three pull requests into `dev`, none merged, deployed or switched on without them.
- `feat/site-pages-redesign`: Pro, For creators, For businesses, Careers, a role, Privacy and Terms in Home's look, behind `public_redesign`. It also fixes what the accessibility checks found on pages already redesigned.
- `feat/tip-box-redesign`: the tip card on other people's websites, behind `public_redesign`.
- `feat/ops-redesign`: the admin, behind a new switch, `ops_redesign`.
- No API answer changes except the new switch in `/health/release`; no migration; no money rule.

# Current task: the redesigned Giving, for the people who run an organisation (27 December 2026)

- The owner approved batch 9 on the review board (Your organisation, What was given, Gifts, Money) and the build plan: one pull request into `dev` for each, in that order, behind `dashboard_redesign`. On 27 December the owner said each Giving pull request may be merged into `dev` once its checks and review pass; none is deployed or switched on in production without them. The owner approved batch 10 (setting up, 13 screens) the same day, to follow in this order: the bank form with Money; adding an organisation with sending its details; details, look and what people are asked; what people give to with branches; codes and printing; people; reports with what changed; plan. On 27 December the owner approved batch 11 too, the giver's two pages, with the receipt in the organisation's style.
- Step 1, branch `feat/giving-redesign-home`: `/dashboard/giving` in eleven parts. Reads, rules and requests are today's.
- Step 2, branch `feat/giving-redesign-given` on top of step 1: Given, from the same read as today's (`GET .../overview`). "3 months" is the last three months, as the owner's drawing has it; today's page keeps its calendar quarter.
- Step 3, branch `feat/giving-redesign-gifts` on top of step 2: Gifts, one gift (`?gift=`) and its receipt. The old addresses `/transactions` and `/gifts/<id>` lead to them.
- Step 4, branch `feat/giving-redesign-money` on top of step 3: Money, withdrawing and the bank form. `/dashboard/giving/settlement` leads to it. Reads, rules, codes and requests are today's hooks; no API or money change.
- Step 5, branch `feat/giving-redesign-start` on top of step 4: Add your organisation (`/dashboard/giving/register`) and sending its details, a page inside Details at `#verification`. Reads, file checks, saving and sending are today's hooks; no API change.
- Step 6, branch `feat/giving-redesign-details` on top of step 5: the rest of Details: its picture, words and contact, the look of the page (`#look`), what people are asked (`#settings`) and how gifts reach them (a sheet, `#route`). No API change.
- Step 7, branch `feat/giving-redesign-lists` on top of step 6: What people give to (`#cats`), Branches, Codes with its print page (`/dashboard/giving/codes/print`) and People. No API change.
- Step 8, the last, branch `feat/giving-redesign-running` on top of step 7: Reports, What changed (`#log`) and Plan. `/dashboard/giving/reports` and `/dashboard/giving/audit` lead to them. No API change.
- Every part of Giving now has its own redesigned screen.
- Step 9, branch `feat/giving-public-redesign` from `dev`: the public giving page (`/give/<organisation>`) and the giver's receipt (`/gift/<gift>`), behind `public_redesign` like the other public pages. No API or money change; gifts still finish on the payment partner's page.
- The drawing's fee line on Plan is left out: the API gives an organisation no fee, and `/v1/plan-fees` is the one for personal tips.
- A Viewer has no Money part, as drawn and approved, so no longer sees which bank is paid (today's page shows it).
- Known gaps, as the API has them today: a paused organisation isn't told why (the drawing gave a reason), an invitation link doesn't say whose it is, and only the owner reads what TipMe asked for.
- Withdrawals keep the emailed code, not the PIN (owner, 27 December).

# Current task: a shared tip and a leaver never deadlock (27 December 2026)

- Branch `fix/business-lock-order` from `origin/dev`; one PR into `dev`, not merged. No migration, no switch, nothing a person sees.
- Lock order for anything about a business is the business, then the membership. A shared tip and a report asked for the business last (by foreign key), so a removal plus a closing place or a payment between them could deadlock (40P01). They now hold the business first, `FOR KEY SHARE`, which never makes one tip wait for another.

# Current task: the email maker, part 1 (25 December 2026)

- Branch `feat/email-maker` from `origin/dev`; one PR into `dev`, not merged or deployed. Plan `docs/superpowers/plans/2026-12-25-email-maker.md`; owner-approved design and Christmas email; rulings in DECISION-LOG 2026-12-25.
- Migration 0187 (new columns, one widened check), renumbered from 0181 when the dashboard redesign (#619) landed on `dev` first. `feat/owner-invite-code` (#618) came second and is 0188.
- Nothing is sent. Sending needs the release (pictures load from the website), Announcements set up in production, the live fee checked, a test to the owner and a second person's approval.

# Current task: the redesigned dashboard, batch 4 (24 December 2026)

- The owner approved batch 4 on the review board and said to build it. One branch and draft PR per screen, stacked on `feat/business-free-limits`, behind `dashboard_redesign` (off). None merged, deployed or switched on without the owner. Batch 5 (supporters and sign-up) isn't approved to build.
- Step 16, `feat/dashboard-redesign-menu`: the account menu and notifications.
- Step 17, `feat/dashboard-redesign-extras`: Referrals and the lost pages.
- Step 18, `feat/dashboard-redesign-help`: Help and What's new.
- Step 19, `feat/dashboard-redesign-work`: Work.
- Step 20, `feat/dashboard-redesign-business`: Business in eight parts, with the choice of who takes tips on Business Free. It removes the "not built" mark from `business_free_limits`.
- Step 21, `feat/dashboard-redesign-codes`: Create your business and Print your codes.
- Step 22, `feat/dashboard-redesign-place`: the pages a customer sees at a business.
- Step 23, `feat/dashboard-redesign-developers`: Developers, the last of batch 4.

# Current task: Business Free's limits after Business Pro (24 December 2026)

- Branch `feat/business-free-limits`, on top of `feat/pin-business-and-apps`; server only, not pushed or merged. The owner's rule of 24 Dec 2026 (`docs/00-DECISIONS.md`, "When Business Pro ends"), behind `business_free_limits`: off, and marked not built. Migration 0183.
- Next: the screens that show `freeLimits` and save the choice (`PUT /v1/me/businesses/{id}/free-limits`), and `apps/web/src/lib/business/pro-plan.ts`, whose words still say everyone keeps taking tips. That step removes the mark.

# Current task: the withdrawal PIN on business and app withdrawals (24 December 2026)

- Branch `feat/pin-business-and-apps`, on top of the redesigned Pro page; server only, not pushed or merged. The signed-in owner's own PIN on `POST /v1/me/businesses/{businessId}/withdrawals` and `POST /v1/me/developer/apps/{clientId}/earnings/withdrawals`, behind `withdrawal_pin` (still off). ADR-0017 amended. No migration.
- Next: the screens that ask for it, and a place to set a PIN for a business owner with no page. Until then today's screens say the PIN is needed and nothing was sent.

# Current task: the redesigned dashboard, batch 3 (24 December 2026)

- The owner approved batch 3 on the review board: Settings, Design my page and the Pro page. One branch and draft PR per screen, stacked on Print (#592), behind `dashboard_redesign`. None merged or deployed without the owner.
- Ruling: paying for Pro from the TipMe balance asks for the withdrawal PIN while `withdrawal_pin` is on (ADR-0017 amended). Stopping Pro runs to the end of the paid month plus the days to pay. The card checkout stays the payment partner's page until TipMe's own payment page can take it.
- Step 13, branch `feat/dashboard-redesign-pro`: the PIN on the server and the Pro page.
- Step 14, branch `feat/dashboard-redesign-settings`: Settings, in eight parts. No server change.
- Step 15, branch `feat/dashboard-redesign-studio`: Design my page, over today's own editor. No server change. The last screen of batch 3; batch 4 is approved and follows.
- On top of it, branch `feat/studio-cover-draft`: TipMe's own covers wait for Publish on that screen (owner, 24 December). `PUT /v1/me/studio/cover-design`, migration 0182 (columns only).

# Current task: the redesigned dashboard, batch 2 (24 December 2026)

- The owner approved batch 2 on the review board: Earnings, Your week and month, Campaigns, One campaign, My QR and Print, including the parts marked "not built yet" there. One branch and draft PR per screen, stacked on batch 1 (step 6, #586). None merged or deployed without the owner.
- Ruling: the heart's faces may be used where something is being made, is missing or failed, never on a failed payment or withdrawal.
- Step 7, branch `feat/dashboard-redesign-earnings`: Earnings on the rebuilt list. No API or money change.
- Step 8, branch `feat/dashboard-redesign-lookback`: Your week and Your month, the heart and its square picture. No API or money change.
- Step 9, branch `feat/dashboard-redesign-campaigns`: the Campaigns list and its New campaign sheet. One campaign follows My QR, whose square card it uses.
- Step 10, branch `feat/dashboard-redesign-qr`: My QR and its square card. No API change.
- Step 11, branch `feat/dashboard-redesign-campaign`: One campaign, with its results, its own page and its QR code. No API change.
- Step 12, branch `feat/dashboard-redesign-print`: Print. The last screen of batch 2. No API change.

# Current task: the redesigned dashboard, batch 1 (24 December 2026)

- Six pull requests into `dev`, none merged or deployed without the owner: (1) the `dashboard_redesign` switch and the new frame, branch `feat/dashboard-redesign-frame`; (2) the withdrawal PIN on the server, `feat/withdrawal-pin-server`; (3) Tips and One tip; (4) Withdraw with the PIN; (5) Home; (6) a tip arriving.
- The approved review board (`design-review/`, not committed) is the source for markup, words and values. Only batch 1 is approved to build. The landing page, money logic, fees and payouts are off limits, except the approved PIN.
- Step 1 changes nothing anyone sees: no screen is on the rebuilt list yet. Its pull request is #581.
- Step 3, branch `feat/dashboard-redesign-tips` (on top of step 1), puts Tips and One tip on the rebuilt list. Reads, rules and requests are today's own (`useTips()`); no API or money change.
- Step 4, branch `feat/dashboard-redesign-withdraw` (on top of steps 2 and 3), puts Withdraw on the rebuilt list with the PIN screens, and makes the admin refuse the two switches in the wrong order.

# Current task: the withdrawal PIN, server only (24 December 2026)

- Branch `feat/withdrawal-pin-server` from `origin/dev`; one draft PR into `dev`, not merged or deployed. A 4-digit PIN on a person's own withdrawals (`POST /v1/me/withdrawals`), `GET`/`PUT /v1/me/withdrawal-pin` and `POST /v1/me/withdrawal-pin/code`, behind the money switch `withdrawal_pin` (off, marked `notBuilt`). ADR-0017; migration 0181. D-04 and D-06 stay OPEN.
- The screens that set and ask for the PIN are step 4 above; it removed the `notBuilt` mark.
- Step 5, branch `feat/dashboard-redesign-home` (on top of step 4), puts Home on the rebuilt list. Withdraw and adding a bank open over it as the Withdraw page's own steps; no API or money change.
- Step 6, branch `feat/dashboard-redesign-moment` (on top of step 5): a tip arriving, and the one line that says so when the person is busy. Then the admin's rule on the order of the two switches.

# Current task: the OAuth test clean-up deadlock (24 December 2026)

- Branch `fix/oauth-test-cleanup` from `origin/dev`; one draft PR, not merged. Test code only: `truncateOAuthApps` runs its transaction again when Postgres ends it as a deadlock (40P01), at most 5 times. It had failed CI's integration (4) on two pull requests that change no API code (#585, #589).

# Current task: measuring paid tips and sharing (22 December 2026)

- Branch `feat/measurement`, plan `docs/superpowers/plans/2026-12-22-measurement.md`; two PRs into `dev`, neither merged or deployed. First: server, privacy page, Ops words and records (migrations 0179 and 0180). Second (`feat/measurement-web`, built on the first): the web sends amount choice, channel and per-page link and QR shares, and resends a tip once without `measure` when an older API copy refuses it. Both are built. Ruling in ADR-0010 (amendment of 22 Dec); D-07 stays OPEN.
- Release: both may ship in one release; server and privacy page first is preferred. A production rollback moves the API and website together; open pages are covered by the resend.

# Current task: homepage redesign (`HomepageV2`) and flat buttons (9 December 2026)

- Branch `feat/design-rework` from `main`; not merged, not pushed. The owner's new homepage design (`docs/design/redesign/boards/HomepageV2.dc.html`) built in `app/page.tsx`, `components/home/` and `app/home.css`, plus one new flat, springy button for the whole site (`packages/ui`: `--btn-*` tokens, `tm-button` variants `primary`, `continue` (ink), `secondary`, `outline`, `inverse`, `quiet`, sizes `sm`/`md`/`lg`). Rulings in DECISION-LOG 2026-12-09.
- No migration, no API change. One domain change: `utee` is reserved (the home's sample note prints its address). The old home components (`marketing.tsx`, `demo-cards.tsx`, `how-lever.tsx`) and about 1,300 lines of home CSS are gone from `globals.css`.
- Next: the owner's answers on the placeholders (HANDOFF), CI, the Linux visual baselines (the Tip button and header buttons changed look), then review.
- Also on this branch: `/for-creators` in the same design system (`app/marketing-v2.css` is the shared foundation, `app/for-creators/creators.css` the page). Local `.env` now uses `PAYMENT_PROVIDER=mock` (not committed).
- Also on this branch: `/for-businesses` in the same system (interactive demos in `components/business-marketing/`). Locally, the `business` and `business_signup` switches were turned on in the Docker database to mirror production (not committed; staff can flip them in `/ops`).
- Also on this branch: business sign-up (`/sign-up?for=business`) in the same system: `app/sign-up/business-stage.tsx`, `business-signup.css`; `sign-up-flow.tsx` uses the stage only on the business path (tipped path and sign-in keep `AuthStage`). Words unchanged.
- Also on this branch: `/pro` in the same system (`app/pro/pro.css`, `components/marketing/pro-switch-demo.tsx`).

# Current task: money in Inter and Inter as the backup letters (17 November 2026)

- Branch `fix/inter-fallback-money` from `origin/dev`; one PR into `dev`, not merged. The owner's three fixes: every amount in Inter with tabular figures (`<Money>` / `.money`), Inter (unicode-range: ₦, combining marks, Latin Extended-B, IPA, Latin Extended Additional) straight after Manrope, DM Serif Display and every Studio face, and `--text-tertiary` #6e6a63. Rulings in DECISION-LOG 2026-11-17.
- No migration, no API change. Linux visual baselines come from CI artifacts only.

# Current task: the last tinted Notices (16 November 2026)

- Branch `refactor/notice-to-design-law` from `origin/dev`; one PR into `dev`, not merged. Replaces all 136 remaining `Notice` uses (55 files: dashboard, settings, account, `/ops`) with `Slip`, `StandingWarning`, `LoadFailed` (Try again) per the states plan and StatesMap; deletes `Notice` and `.tm-notice`. Words unchanged. Rulings in DECISION-LOG 2026-11-16.
- No migration, no API change. Linux visual baselines, if any change, come from CI artifacts.

# Current task: Studio Tip bar and the sample announcement (16 November 2026)

- Branch `feat/studio-sticky-tip-bar` from `origin/dev`; one PR into `dev`, not merged. A Studio page's tip rail takes the standard panel class (`profile-composer`): same tip block styling and, on a phone, the same fixed Tip bar; `studio.css` only places the rail. The staff preview's sample announcement is now an evergreen product update (no prices, no dates). Member emails say "our payment partner" instead of "the payment provider" (4 strings in `account-events.ts`).
- No migration, no API change. Studio Linux visual baselines come from CI. Studio editor files untouched.

# Current task: admin money screens (16 November 2026)

- Branch `feat/ops-pro-refunds-reverse` from `origin/dev`; one PR into `dev`, not merged. Screens for APIs that already existed: a page's Pro payments with a reasoned "Refund…" (`pro.refund`, `pro_refunds` switch) on `/ops/pages`; "Take back this tip" (`tip.reverse`) on refund-or-chargeback issues; `team_tips` and `business_owners` marked not built (`notBuilt` in the catalogue) and refused on (`409 SWITCH_NOT_BUILT`).
- API changes: the Pro payments list is readable whatever the switch and returns `{ refundsOn, payments }` with each payment's month; asking for a refund still needs the switch. No migration. Page Studio files untouched.
- Next: CI, owner review and merge into `dev`.

# Current task: admin UI audit fixes (15 November 2026)

- Branch `fix/ui-audit-ops` from `origin/dev` (with #241). The admin findings F1–F26 of the UI audit, built from the OpsShell/OpsPages boards: one page root (`.ops-page-body`), recessed tiles, purple never a state colour (state badges, green switch lamp, black save/continue and reasoned actions), Switches as hairline rows, phone tables as stacked cards, `EmptyWell`, pricing behind "…" openers, `.tm-choice > span`, an in-frame missing page. Rulings in DECISION-LOG 2026-11-15.
- Must merge after the release PR #242. Left: F12, F18, F19 (another PR's copy), F20 (status wording), the six-box code input (F17).

# Current task: dashboard UI audit fixes (15 November 2026)

- Branch `fix/ui-audit-dashboard` from `origin/dev` (after #241). One PR into `dev`, not merged; it must merge after release PR #242. CSS (dashboard.css only; the route-css test stays green), small TSX changes (nav-account, earnings, bar chart, tips empty state, QR thumbnails, recap slip, campaigns stacked rows), one new spec (`dashboard-layout.spec.ts`), `nav-account.spec.ts` updated. No migration, no API change.
- Left for others or the owner: the profile-error redirect and endless data skeletons (behaviour agent), copy strings, the campaign editor form, the claim moment, a one-row bar at 1440 (tabs or sidebar), page-shaped skeletons, the remaining generic `Notice`s, avatars, money/date formats.
- Next: CI, then the owner merges after #242.

# Current task: UI audit fixes, behaviour and words (15 November 2026)

- Branch `fix/ui-audit-behaviour-copy` from `origin/dev`. Audit items: the dashboard shell sends only a signed-out answer (401) to Sign in; a server or network failure shows "We couldn’t load your dashboard" with Try again (`lib/dashboard-load.ts`, `components/dashboard/load-failed.tsx`). Panel reads now give up after 15 s (`lib/panel-read.ts`): a read that never answered kept Tips and Earnings on a skeleton forever (reproduced in e2e). Home, Tips, Earnings and Withdraw use one error slip with Try again. Copy: no fee policy id on tip detail, no "provider"/"funds-flow approvals" in user words, campaign switch hint on its own line, admin Pages space, enrolment hint without a command, "Staff members" heading, a recap not made yet is neutral.
- No CSS, no migration, no API change. Tests: `apps/web/test/dashboard-load.test.mjs`, `panel-read.test.mjs`, `payment-mode-copy.test.mjs`; e2e `tests/e2e/dashboard-read-failures.spec.ts` plus copy assertions in touched specs. Next: CI, owner review and merge into `dev`.

# Current task: the home page's first paint (15 November 2026)

- Branch `perf/home-first-paint` from `origin/dev`. Production (be8d4167) failed the release check's speed budget: `/` LCP 2876 and 2136 ms (budget 2000). The LCP is the headline and equals FCP: the whole first paint waited for one render-blocking stylesheet, `globals.css`, which grew from 175 KB to 299 KB source (26.8 to 41.9 KB gzip served) between the 4 Nov release (ffb3485d) and now, mostly dashboard and admin styles that every public page downloaded.
- Built: rules that can match only under `/dashboard` or only under `/ops` moved to `app/dashboard/dashboard.css` and `app/ops/ops.css`, imported by those layouts. A rule of `globals.css` that must still follow a moved one (same specificity, a shared property) is repeated in the area file so the cascade order is unchanged, also after client navigation between areas; `test/route-css.test.mjs` checks the copies match and holds the home page's stylesheets to 32 KB gzip. Release check: `coldVisitor` (the staging ticket only, empty cache) and `throttledLcp` fails a load that used the cache.
- Next: CI, the owner merges into `dev`, staging release check (now cold), then production.

# Current task: the production migration deadlock fix (15 November 2026)

- Branch `fix/deploy-migration-deadlock` from `origin/dev`. Deploy production (main @ `05231073`) failed twice at Migrations with 40P01: drizzle runs migrations 0071–0112 in one transaction, which deadlocked with the old workers' jobs. Each attempt rolled back; production is unchanged.
- `deploy-production.sh` pauses the running `worker-a`/`worker-b` (`docker compose stop`) before migrating; the exit trap starts the same containers again (`docker compose start`) if the deploy stops before the replace step. Staging's `deploy.sh` does the same for `worker`. `release-migrate` keeps `lock_timeout` 10 s and retries 40P01/55P03 up to 3 attempts (5 s, then 15 s apart).
- No migration. Tests: `scripts/deploy-production.test.mjs`, `scripts/deploy-scripts.test.mjs` (fake docker), `packages/database/test/migrate-retry.test.mjs`. Next: CI, the owner merges into `dev`, staging full pass, `dev` → `main`, re-run Deploy production.

# Current task: the backlog merge train, withdraw and audit fixes, missed visits, public boards (12 November 2026)

- Branch `train/backlog` from `origin/dev` at `c4966605` (the Pro train, #190, merged): #191 (`feat/backlog-withdraw-visits`: R1, D1, S1, X1 and missed visits) and #192 (`feat/backlog-public`: coming soon from `PRODUCTION_LAUNCH_AT`, QR print, the tip form restyle and its two proposals) merged in that order with `--no-ff`. Merging it marks both merged. No conflicts.
- No migration. One new route, `GET /v1/me/visits-today` (#191); OpenAPI and access-control docs regenerated (unchanged by the merge, `--check` passes).
- Docs the feature PRs could not add: boards `ComingSoon`, `QrPrint` and `TipForm` copied unchanged into `docs/design/redesign/boards/` and listed in the README; DECISION-LOG entries for both PRs. The Linux visual baselines for the restyled tip form come from the train's CI run.
- Open for the owner: whether the owner's own visits count as missed visits; the two unproven withdraw sentences; the tip form's minimum hint and one line under Tip (built with defaults); the QR Print key purple or black; "opens at midnight" wording.

# Current task: merge train 3, the changelog and What's new (6 November 2026)

- Branch `train/3` from `origin/dev` at `f03801bc` (trains 1 and 2 merged): #160 (schema), #164 (ingest), #166 (CI), #162 (admin API), #169 (admin screens) and #163 (What's new) merged in that order with `--no-ff`, so each PR's head commit is in it. One PR into `dev`.
- Migration regenerated with drizzle-kit at merge time: `0084_changelog` (#160, was `0079_changelog`). The generated part now also lists `businesses.manage` in the permission checks; the hand-written grants are re-appended byte for byte.
- `changelog.publish` is the fourteenth serious action, beside train 2's `business.verify` and `tip.reverse`.
- Nothing is switched on until the owner follows `docs/runbooks/changelog.md` (the Actions secret and variable, the server secret, a deploy). Next: CI on the train PR, then the owner merges it. Evidence: `.superpowers/program/train3-report.md` (main checkout).

# Current task: changelog PR 6, What's new (`feat/whats-new`, #163) (6 November 2026)

- Built on PR 1: the DB reads and the seen marker, the three `/v1/me/whats-new` routes, the menu item, the phone link, the Home slip and the page, and the public-pages guard test. `deleteAccount` now removes `changelog_reads`.
- Unit and the touched integration tests pass. E2E did not run on the builder's lane (lane 8 was in use by `preview`); merge train 3 ran `whats-new.spec.ts` and `dashboard.spec.ts` on lane 3.
- Users see nothing until entries are ingested, approved and live. Evidence: `.superpowers/program/cl6-report.md` (main checkout).

# Current task: changelog PR 5, the admin screens (`feat/changelog-ops-web`, #169) (6 November 2026)

- Built on PR 4: "Changelog" sits in the admin menu's Email and records group, for `changelog.edit` or `changelog.publish`.
- `/ops/changelog` has the All / Drafts / For users / Staff only filters (`?view=`), state stamps, "Waiting in Approvals" and "Edited since asking".
- `/ops/changelog/[number]` edits the staff text, the user text and who sees it, previews the exact user line, flags provider names and regulatory claims by the field, and offers Approve (publish) or Ask for approval (edit), plus Withdraw.
- `OpsChangelogRow.editedSinceAsking?` is added to PR 4's admin operation.
- Verified by the builder: lint, typecheck, format, `pnpm test`, 130 touched integration tests, and e2e `ops-changelog` (7) with `ops-screens`, `ops` and `ops-usernames` (27/27 on a clean lane database). Evidence: `.superpowers/program/cl5-report.md` (main checkout).

# Current task: changelog PR 4, the admin API and approval (`feat/changelog-ops-api`, #162) (6 November 2026)

- Admin operations in `operations/changelog-admin.ts`: list, read, edit, approve and withdraw.
- `askPermission` on serious actions, so editors ask with `changelog.edit` and publishers decide with `changelog.publish`. An editor never runs it alone: with nobody to approve they get `APPROVAL_NO_APPROVER`. A requester must still hold the ask permission at approval.
- `changelog.publish` was the twelfth serious action on its branch; on dev after merge train 3 it is the fourteenth (after train 2's `business.verify` and `tip.reverse`).
- Six `/v1/ops/changelog` routes, plus the 409/404/422 error mappings. Evidence: `.superpowers/program/cl4-report.md` (main checkout).

# Current task: changelog PR 3, the CI sender and sync (`feat/changelog-ci`, #166) (6 November 2026)

- `scripts/changelog-client.mjs`: signing matches the API's pinned fixture; the body is cut by UTF-8 bytes to stay under 128 KiB; one retry on a network error or 5xx.
- `scripts/changelog-send.mjs` and `.github/workflows/changelog-draft.yml`: PRs merged into dev, plus a hand-run resend.
- `scripts/changelog-sync.mjs` and `.github/workflows/changelog-sync.yml`: git ancestry, and a 14-day stuck warning by commit date.
- "Changelog" steps in `deploy-production.yml` and `deploy-staging.yml`, with `continue-on-error`; the staging one comes before the staging-pass record.
- The PR template gains `## For users`; `docs/runbooks/changelog.md`.
- Nothing is switched on until `CHANGELOG_SIGNING_SECRET` and `CHANGELOG_API_URL` are set (runbook). Evidence: `.superpowers/program/cl3-report.md` (main checkout).

# Current task: changelog PR 2, signed ingest (`feat/changelog-ingest`, #164) (6 November 2026)

- `recordChangelogDraft`, `pendingForRelease` and `markReleased` in `packages/database/src/operations/changelog.ts`.
- The HMAC signature check (`apps/api/src/changelog/changelog-signature.ts`; 300 s window, constant time).
- `POST /v1/webhooks/changelog/{drafts,pending,releases}`: 404 without `CHANGELOG_SIGNING_SECRET`, 401 `CHANGELOG_SIGNATURE_INVALID` before parsing, 128 KiB raw body, `changelog_ingest` 60/min.
- The new access kind `ci-signature`; threat model A12; the secret is passed blank in the production and staging composes and env examples.
- The builder's full local integration suite passed except the docker-only backup and base-backup tests (environmental). Evidence: `.superpowers/program/cl2-report.md` (main checkout).

# Current task: changelog PR 1, schema (`feat/changelog-schema`, #160) (6 November 2026)

- Contracts: `changelog.ts`, the `changelog.edit`/`changelog.publish` permissions and five error codes.
- Migration `0079_changelog` (renumbered `0084_changelog` in merge train 3): `changelog_entries` and `changelog_reads`, the permission checks, and the grants (owner both, every role but release_check gets edit).
- The `changelog.publish` serious action moved to PR 4. Evidence: `.superpowers/program/cl1-report.md` (main checkout).

# Current task: merge train 2, TipMe for businesses (6 November 2026)

- Branch `train/2` from `origin/train/1` (#161): #140 (B0), #147 (B1), #145 (B2), #146 (B3), #143 (B4), #148 (B5), #149 (B6), #154 (B7), #152 (B8), #144 (R2-0), #150 (R2-A), #157 (R2-C1) and #159 (R2-B) merged in that order with `--no-ff`, then origin/train/1 again (QR font fix). One PR into `dev`; it merges after #161.
- Migrations regenerated with drizzle-kit at merge time: `0081_business` (B0, was 0078; owner grant re-appended), `0082_business_release2` (R2-0, was 0079; hand-written triggers re-appended byte for byte), `0083_reversal_partner_keeps_fee` (R2-A, was 0080; `--custom`, SQL identical).
- Everything stays behind `BUSINESS_ENABLED`, `BUSINESS_SHARES_ENABLED` and `TEAM_TIPS_ENABLED` (all default false).
- Next: CI on the train PR, then the owner merges #161 and this one. Evidence: `.superpowers/program/train2-report.md` (main checkout).

# Current task: merge train 1 (6 November 2026)

- Branch `train/1` from `origin/dev` at `44fcd42c`: #158, #137, #142, #141, #139, #151, #134, #138, #153, #155 and #156 merged in that order with `--no-ff`, so each PR's head commit is in it. One PR into `dev`.
- Migrations regenerated with drizzle-kit at merge time: `0079_tip_start` (#134, was 0078) and `0080_supporters` (#138, was 0078); SQL identical to the branches'.
- Next: CI on the train PR, then the owner merges it. Evidence: `.superpowers/program/train1-report.md` (main checkout).

# Current task: username reservation PR 2, take-backs (6 November 2026)

- Branch/worktree: `feat/username-takebacks` / `.worktrees/username-takebacks`, test lane 4, with `origin/dev` at `b86c7b99` (#128) merged, not pushed. One migration, `0078_handle_take_backs`.
- Done: Tasks 5 to 13 of `docs/superpowers/plans/2026-11-04-username-reservation.md`: the take-back table and fixed words, the four emails, the `username.take_back` serious action with request and cancel routes, the dashboard banner and its seen-time, the user's choice during the notice, the worker sweep (notice, reminder, deadline, the 14-day never-reached path), the free change after an assigned username, take-backs on Usernames, Pages and Search, and the runbook and decisions note. Not PR 3 (no-notice take-backs).
- Next: review; do not deploy to production before the terms' "Your username" section is on `main`. Evidence: `.superpowers/program/b2-report.md`.

# Current task — live updates PR 2: plan, withdrawals and banners (5 November 2026)

- Branch/worktree: `feat/live-updates-2` / `.worktrees/live-updates-2`, from `origin/dev` at `931a545`, test lane 5. Committed, not pushed. Plan `docs/superpowers/plans/2026-11-04-live-updates.md` Tasks 13-15. No migration.
- Built: worker mappings (payout paid/failed, freeze opened/released, the switch to all, payout start, payout setup sweep, weekly reports); API publish points (profile, withdrawals, payments, account); `GET /v1/me/withdrawal-quote?scope=local` so a live re-read never calls the payment partner; the web side (shell, Withdraw, Home, Settings dirty-form rule, QR studio, reports, bell).
- Evidence and rulings: `.superpowers/program/c2-report.md` (main checkout).
- Next: review, then PR 3 (Task 16, staff stream).

# Current task — Make it yours, PR B: the Pro starting amount (5 November 2026)

- Branch/worktree: `feat/miy-start-amount` / `.worktrees/miy-start-amount`, test lane 2, off `origin/dev` `931a545` (#125, #127 merged). Not pushed.
- Built: Tasks B1-B4 of `docs/superpowers/plans/2026-11-05-make-it-yours.md`. `tipStartAllowed`; `TipAmounts.startMinor?` and `tipAmountsSchema.startMinor` (nullable, optional); migration `0078_tip_start` (renumbered `0079_tip_start` in merge train 1) (`profiles.tip_start_minor`, check `profiles_tip_start_in_presets`); `setTipAmounts` takes `startMinor` (null clears, omitted keeps it while still offered, `INVALID_TIP_START` is 400 `fields: ['startMinor']`); `tipAmountsOf` sends it only for a Pro page's own payable amounts; `amountOptions().defaultMinor` uses it; Settings > Tip amounts (Pro) has "Your page starts on".
- Next: review, then push and open the PR into dev. Then PR D (pinned note and accent).

# Current task — Pro additions PR 3, repeat supporters: the supporter's choice (6 November 2026)

- Branch/worktree: `feat/repeat-supporters` / `.worktrees/repeat-supporters`, test lane 8, from `origin/dev` at `bf6629f8`. Not pushed. Plan: `docs/superpowers/plans/2026-11-05-pro-additions.md`, Tasks 3.1 to 3.5 only.
- Built: the opt-in key store (`apps/web/src/lib/supporter-keys.ts`), `supporterKey` on the intent request, migration `0078_supporters` (renumbered `0080_supporters` in merge train 1) (`supporters`, `tip_supporters`; regenerate at merge if another migration lands first), recording inside `createPaymentIntent`'s transaction (Pro, a name, `SUPPORTER_RECOGNITION` on), the receipt's `recognised` and "Stop {name} recognising me" (`POST /v1/tips/{tipId}/recognition/stop`), the tick box, redaction in logs and Sentry, the runbook, the privacy outline line, the threat-model row P11 and the decisions entry.
- Next: owner review; the controller pushes a draft PR and follows CI's full e2e suite. Then PR 4 (the recipient's list). Turning `SUPPORTER_RECOGNITION` on in production is the owner's call under D-07.
- Evidence: `.superpowers/program/pro3-report.md` (main checkout).

# Current task — TipMe for businesses, PR B2: the admin side (6 November 2026)

- Branch/worktree: `feat/business-b2` / `.worktrees/business-b2`, off `feat/business-b0` (`3888c8e6`), test lane 5. Not pushed. Plan Tasks 8–10.
- Done: `/v1/ops/businesses` list and detail (search.view, contacts masked), reveal (private.view, reason, audited), suspend and restore (businesses.manage, reason, audited; suspending ends open shifts as `expired`), `business.verify` as a serious action (pinned on status and slug; resolves `business_waiting`; tells owners in-app); the web revalidate route takes a business slug (`business:<slug>` tag); the admin Businesses list and detail pages, a "Businesses" menu entry shown only while the feature is on, and a link from a `business_waiting` issue.
- Next: coordinator review; rebase onto dev once B0 merges; full e2e on CI. B4 must tag its `/b/` reads with `businessTag(slug)` from `apps/web/src/lib/business/business-tag.ts`.

# Current task — TipMe for businesses, PR B4: the supporter's flow (6 November 2026)

- Branch/worktree: `feat/business-b4` / `.worktrees/business-b4`, off `feat/business-b0` (B0 not yet on dev), test lane 0. Not pushed. Plan: Tasks 14–15.
- Done: public reads (`publicLocation`, `searchBusinessPeople`, `publicStaffTipPage`) and their routes under `/v1/b/`; `/b/<business>/<location>` with the header, picker, search, "I don't see them" and "Tip {name} again"; the staff page with today's tip form and `business` prop; remembered tips carry the business slug; `/api/revalidate` accepts `{ business }`.
- Next: rebase onto dev once B0 merges; full e2e on CI. Evidence: `.superpowers/program/b4-report.md` (main checkout).

# Current task — states and feedback, PR B public (5 November 2026)

- Branch/worktree: `feat/states-b` / `.worktrees/states-b`, test lane 1, from `origin/dev` at `931a545`. Not pushed.
- Built: Task 9 (public places: tip form Not sent slip with the proven safe line, amount flag and lit key, report page and unsubscribe keys, page slips on unsubscribe, mock checkout and receipt; `states-migration` and `money-safety-lines` guards). By the coordinator's scope change: Task 16 (connection mechanism, `lib/connection.ts`, `useOnline`) and Task 17 (connection copy in `lib/connection-copy.ts`, owner-approved 5 Nov 2026, `docs/design/DECISION-LOG.md`).
- Evidence: `.superpowers/program/states-b-report.md`.
- Next: review, push and PR into dev. Tasks 16 and 17 touch sign-in and welcome, which PRs C and D restyle: expect small conflicts there.

# Current task — public boards PR 1, app icons (6 November 2026)

- Branch/worktree: `feat/app-icons` / `.worktrees/app-icons`, test lane 9, from `origin/dev` at `246bebb2`. Committed, not pushed. Front end only: no API, contract, database or payment change.
- Plan: `docs/superpowers/plans/2026-11-05-public-boards.md` (on `feat/claim-moment`), PR 1, Tasks 1.0 to 1.4. `apple-icon` (180), `/icons/192.png`, `/icons/512-maskable.png` and `/manifest.webmanifest` (display `browser`), all open in both gates; the tab icon stays `icon.svg`.
- Next: CI's full e2e run (only `app-icons.spec.ts` and `quality.spec.ts` ran locally, per the 6 Nov overload rule).

# Current task — public boards PR 6, the claim moment (6 November 2026)

- Branch/worktree: `feat/claim-moment` / `.worktrees/claim-moment`, test lane 9, from `origin/dev` at `bf6629f8`. Committed, not pushed. Front end only: no API, contract, database or payment change.
- Plan: `docs/superpowers/plans/2026-11-05-public-boards.md`, PR 6 (Tasks 6.0 to 6.3). "@handle is yours." plays once after the server confirms a claim (a one-time session-storage marker), with a 30 ms vibration where allowed, a still scene under reduced motion and no sound.
- Next: CI's full e2e run (only `welcome.spec.ts` and `accounts.spec.ts` ran locally, per the 6 Nov overload rule); then PR 7 (keepsake) builds on the same welcome files. PR 10 (the stamp sound) waits for the owner (Q5).

# Current task — public boards PR 2, share cards (6 November 2026)

- Branch/worktree: `feat/share-cards` / `.worktrees/share-cards`, test lane 8, from `origin/dev` at `246bebb2`. Committed, not pushed. Front end only: no API, contract, database or payment change.
- Plan: `.superpowers/program/plans/2026-11-05-public-boards.md`, PR 2, Tasks 2.0 to 2.4. The general card in the new materials; `/@handle` advertises `/people/<handle>/share-card` (name, role, handle, cover colour; initials, no photo; TipMe purple for photo and colourless covers); anything else answers the general card with 200.
- Next: CI's full e2e run (only `share-cards.spec.ts` and `quality.spec.ts` ran locally, per the 6 Nov overload rule).

# Current task — public boards PR 4, QR studio (6 November 2026)

- Branch/worktree: `feat/qr-studio-restyle` / `.worktrees/qr-studio`, test lane 4, from `origin/dev` at `246bebb`. Committed, not pushed. Front end only: no API, contract, migration or payment change.
- Done: Tasks 4.0 to 4.4 of the public boards plan (PR 4): the code on a paper panel (`.qr-studio__panel`); the one status line directly under the Upgrade panel, before the style lists, at every width; designs in Patterns, Cards and Photo by the API's `kind` (`lib/qr-groups.ts`); the Free card lettered in Manrope (`lib/brand-font.ts`, `drawQrCard`'s `fontFamily`). The `QrStudio.dc.html` board was not on disk to copy.
- Next: the controller pushes the branch as a draft PR; CI runs the full e2e suite. Then PR 5 (QR print) builds on `qr-card.ts` and the QR CSS block. Evidence: `.superpowers/program/pub4-report.md` (main checkout).

# Current task — TipMe for businesses, PR B1: applying for a business, locations and managers (6 November 2026)

- Branch/worktree: `feat/business-b1` / `.worktrees/business-b1`, off local `feat/business-b0` (not yet merged), test lane 4. Not pushed. Plan: `docs/superpowers/plans/2026-11-06-business.md` Tasks 6–7 plus the owner's answer Q3.
- Done: `business-manage.ts` (apply, detail, edit, add/edit/close location, list/remove managers) and the eight `/v1/me/businesses` routes; `business_apply` rate limit (10 an hour per person); `/health/release` carries `business`; `/for-businesses` and the header's "Businesses" choice follow it (create a business when on, the coming-soon form when off); `/dashboard/business/apply`; the Details, Locations and Managers sections; Home's "Add your business".
- Next: coordinator review; rebase onto dev once B0 merges; the full e2e suite on CI. Verifying a business is PR B2; inviting managers is PR B3.

# Current task — TipMe for businesses, PR B3: invitations and membership (6 November 2026)

- Branch/worktree: `feat/business-b3` / `.worktrees/business-b3`, off `feat/business-b0` (`3888c8e6`, not yet on dev), test lane 2. Not pushed. Plan Tasks 11–13 and the owner's answer on invitations (email, one-time link, TipMe username; block a business).
- Done: invitations (operations, `business_invitation` email, API), membership lifecycle (list, remove, leave, display choices, account deletion's M13 rules), the People section on the Business page, the Work page's invitations and "How you show here", `#join=` kept through sign-in.
- Next: rebase onto dev once B0 merges; regenerate OpenAPI and docs after merging; CI's full e2e. The People section draws only once B1's `GET /v1/me/businesses/:id` exists (the e2e stands in for it).

# Current task — TipMe for businesses, PR B5: the note after paying (6 November 2026)

- Branch/worktree: `feat/business-b5` / `.worktrees/business-b5`, off `origin/feat/business-b0` `3888c8e6` (B0 not merged yet; rebase onto dev once it is), test lane 7. Not pushed. Plan Tasks 16–18.
- Done: `POST /v1/tips/:tipId/business-note` (status token, no cookie, `business_note` rate limit), `businessNote` on the paid receipt, the note block on the receipt (tags, a few words, Skip), member and manager reports (hidden from the business at once, one issue), the ops reveal and restore/remove, the Work page's "Notes about you", `noteShownToBusiness` / `notesVisibleToBusiness` for B7. No migration; contracts gain `noteReviewSchema`, `WorkNoteView`, `OpsBusinessNote`.
- Next: coordinator review, push as a draft PR, full e2e on CI. The Work page notes need B3's `GET /v1/me/work` to show outside tests.

# Current task — TipMe for businesses, PR B6: on shift (6 November 2026)

- Branch/worktree: `feat/business-b6` / `.worktrees/business-b6`, off `origin/feat/business-b0` (B0 not yet on dev), test lane 8. Not pushed. Plan: Task 19.
- Done: `startShift`, `endShift`, `expireShifts` (a shift that ran out closes 'expired' at the 14-hour mark, on the next start or end; no job); the four shift routes under `/v1/me/`; each change asks the web to refresh `/b/<business>/…` (`revalidateBusiness`, B2's identical method); Work → "On shift" card; Business → "On today" switches.
- Next: rebase onto dev once B0 merges; full e2e on CI. Evidence: `.superpowers/program/b6-report.md` (main checkout).

# Current task — TipMe for businesses, PR B7: what the business sees (6 November 2026)

- Branch/worktree: `feat/business-b7` / `.worktrees/business-b7`, off `origin/feat/business-b0`, test lane 5. Not pushed. Plan: `docs/superpowers/plans/2026-11-06-business.md` Tasks 20–21.
- Done: insights and notes for a manager (k ≥ 3, no naira by default, leavers folded into totals, opaque note references), share-my-amounts, the This week and Notes sections, the Work share switch.
- Next: coordinator review; B5 resolves note references in its manager report route; rebase onto dev after B0 merges and rerun `pnpm api:openapi` and `pnpm docs:generate`.

# Current task — TipMe for businesses, PR B8: printed location signs and staff badges (6 November 2026)

- Branch/worktree: `feat/business-b8` / `.worktrees/business-b8`, off `origin/feat/business-b0` (`8e7a9752`), test lane 2. Not pushed. Plan: `docs/superpowers/plans/2026-11-06-business.md` Task 22 (B8 only).
- Done: `GET /v1/me/businesses/:id/codes` (manager scope; `BUSINESS_NOT_VERIFIED` while pending or suspended, M12); `BusinessCodes` gains the business and location names; `apps/web/src/lib/business-sign.ts` draws the sign and badge with `qrMatrix` / `renderQrPixels`; Business → Codes, the print view `/dashboard/business/codes/print` (A5 sign, A6 table tent, 85 × 55 mm badge, one per page, black or purple), Work → My code.
- Next: coordinator review, rebase onto dev once B0 merges, CI's full e2e suite. When B1 and B3 land, the e2e spec's stand-ins for their detail and work routes can go.

# Current task — TipMe for businesses, PR R2-B: a business's own balance and withdrawals (6 November 2026)

- Branch/worktree: `feat/business-r2-b` / `.worktrees/business-r2-b`, off local `feat/business-r2-a` `92dff2ec` (includes R2-0 and B0; not on origin), test lane 2 (template `tipme_it_lane2_r2b`, Redis db 13). Not pushed. Plan: `.superpowers/program/plans/2026-11-06-business.md`, "PR R2-B" (Task 30). No migration.
- Done: `buildPayoutPosting` takes a `businessId` (debits `business_payable`); `MoneyOwner` (`operations/owner.ts`); `businessWithdrawalQuote` and `requestBusinessWithdrawal` share the person's quote/request code (`quoteFor`/`requestFor`), locking the `businesses` row, re-checking the open owner under it, refusing `BALANCE_BELOW_ZERO`; `holdsOf` (a business stops on any owner's takeover hold) in request, start job, staff case and reconcile; paid/failed/conflict paths, the start job's fee-credit lock and `account-mail` work for business payouts (owners mailed, with the business's name); `setPayoutDestination`/`getPayoutDestination` for a business (code to the acting owner; every owner told of a change); `/v1/me/businesses/:id/{balance,withdrawal-quote,withdrawals,payout-destination[/code|/resolve]}` (owners only, 404 for anyone else, both flags); the web Money section (owners only) reusing `GetPaidCard`.
- Next: coordinator review; owner's answer on the funds-flow question (shares sit in the person's partner account; R2-B works with the pretend partner only, live answers `PAYOUT_SETUP_NEEDED`); whether a business needs its own withdrawal holds (migration); a business withdrawals history list.

# Current task — TipMe for businesses, PR R2-A: ledger, share line and reversals (6 November 2026)

- Branch/worktree: `feat/business-r2-a` / `.worktrees/business-r2-a`, off local `feat/business-r2-0` `f13146bb` (R2-0 with its review fixes), test lane 6 (template `tipme_it_lane6_r2a`). Not pushed. Plan: `.superpowers/program/plans/2026-11-06-business.md`, "PR R2-A" (Tasks 28–29), Q7–Q9 defaults kept by the owner (share of the person's net after TipMe's fee).
- Done: `buildPaymentPosting` with `businessShare` and `teamSplits` (golden-identical without them); `buildReversalPosting`; the share posted as its own `business_payable` line in the payment's transaction; `reverseTip` (proportional, works on what earlier reversals left, below zero allowed, `balance_below_zero` issue); `BALANCE_BELOW_ZERO` on withdrawals; `businessBalanceIn`; `tip.reverse` serious action and `POST /v1/ops/issues/:id/reverse-tip` behind `BUSINESS_ENABLED` + `BUSINESS_SHARES_ENABLED`; `flagPaymentReversal` names the business and no longer throws on a team tip.
- Next: coordinator review; R2-C2 writes `tip_business_shares` at intent time (using `tipme_share_agreement_at`) and fixes the release-1 readers of `recipient_net_minor`; R2-B's business withdrawals lock the business row and refuse `BALANCE_BELOW_ZERO`; an ops UI button for `tip.reverse` (API only here).

# Current task — TipMe for businesses, PR R2-C1: the share agreement (6 November 2026)

- Branch/worktree: `feat/business-r2-c1` / `.worktrees/business-r2-c1`, off local `feat/business-r2-0` `f13146bb` (R2-0 with its review fix; B0, B1 and B3 not merged yet), test lane 3. Not pushed. Plan: `.superpowers/program/plans/2026-11-06-business.md`, "PR R2-C1" (Task 31) and the owner's answers (Q9: a share of what the person receives after TipMe's fee).
- Done: `packages/database/src/operations/share-agreements.ts` (propose, list, withdraw, accept, decline, suggest another split, the business answering a suggestion, report the business, `endShareAgreements` for leaving); routes in `share-agreements.controller.ts` behind `BUSINESS_ENABLED` and `BUSINESS_SHARES_ENABLED`; mail `share_proposed`; the Business page's "Share of tips" section and the Work page's card; domain `shareStartsAt`, `lagosDateOf`, `lagosMonthOf`.
- Next: review; once B3 is on the base, call `endShareAgreements(tx, memberId)` from B3's `endMembership` (one line) and drop the two mocked reads in `tests/e2e/business-shares.spec.ts`.

# Current task — TipMe for businesses, PR R2-0: release 2 foundation (6 November 2026)

- Branch/worktree: `feat/business-r2-0` / `.worktrees/business-r2-0`, off local `feat/business-b0` `3888c8e6` (B0 not merged yet), test lane 6. Not pushed. Plan: `.superpowers/program/plans/2026-11-06-business.md`, "PR R2-0" (Tasks 26–27) and the owner's answers at the end.
- Done: the decisions entry "Business release 2 (owner's report, 6 Nov 2026)" (the owner's report, not a regulatory approval; D-03/D-04/D-05 keep their status) and a D-05 note; terms and privacy sections on shares and team tips; migration `0079_business_release2` (shares, reports, team splits, table cards and assignments, business-owned ledger accounts/payment accounts/destinations/payouts, `reversal` transactions, database guard triggers); domain `splitShare`/`splitEqually` and the share constants; contracts, error codes, two issue kinds; `BUSINESS_SHARES_ENABLED` and `TEAM_TIPS_ENABLED` (off by default) with 404 guards; empty controllers for R2-A..R2-E; fixtures `seedAgreement`, `seedTableCard`.
- Next: coordinator review; rebase onto dev after B0 merges and regenerate `0079_business_release2` if another migration lands first; then R2-A, R2-B, R2-C1, R2-E.

# Current task — TipMe for businesses, PR B0: schema, contracts, attribution, shells (6 November 2026)

- Branch/worktree: `feat/business-b0` / `.worktrees/business-b0`, off `origin/dev` `b86c7b99`, test lane 6. Not pushed. Plan: `docs/superpowers/plans/2026-11-06-business.md` Tasks 0–5 (B0 only); spec `docs/superpowers/specs/2026-11-06-business-design.md`; the owner's answers of 6 Nov are at the end of both.
- Done: the decision entries; domain helpers (slugs, shifts, Lagos weeks); contracts (every shape the lanes share, invitations by email, link or username with a per-business block, `businesses.manage`, two issue kinds, two notification kinds, the error codes); migration `0078_business`; attribution in `createPaymentIntent` (ignored, never refused, when it doesn't hold); `BUSINESS_ENABLED` (off by default) with a 404 guard; empty lane controllers; `GET /v1/me/business-roles`; the Business and Work shells; `/b/*` placeholders; CSS marker blocks; fixtures for every lane.
- Next: coordinator review, push, and the full e2e suite on CI. Then wave 1 (B1–B8) branches off dev after B0 merges. Regenerate `0078_business` if another migration lands first.

# Current task — animated covers (5 November 2026)

- Branch/worktree: `feat/animated-covers` / `.worktrees/animated-covers`, test lane 3, with `origin/dev` at `1cb0cad` (#109–#126) merged, not pushed.
- Done: Tasks 1 to 8 of `docs/superpowers/plans/2026-11-04-animated-covers.md`; review items I1 (migration regenerated with drizzle-kit as `0077_cover_animation`, journal idx 77, strict journal test unchanged), I2 (the Pro page row re-added on dev's page, drawn with the real `ProfileCover`), I3 (cold-context LCP), M1, M2. The Make it yours card is now "Covers that move, QR codes that are yours".
- Next: owner review; push and open the PR into dev. Evidence: `.superpowers/program/e-merge-report.md`.

# Current task — Make it yours: the note consent tick box and the thank-you line (5 November 2026)

- Branch/worktree: `feat/make-it-yours` / `.worktrees/make-it-yours`, test lane 2. One PR into `dev` (ruling: C and A ship together). One migration, 0076 (`tip_messages.may_show`; `profiles.thanks_line`, `thanks_style`, `thanks_signed`), regenerated after merging `origin/dev` (#112–#124).
- Built: the consent tick box ("{first name} may show this note on their page") and `noteMayShow`; `PUT /v1/me/thanks`; the receipt slip (Paper on Free; Paper, Violet or Night and a first-name signature on Pro; nothing while the page is suspended); Settings > "Make it yours" with "Your thank-you" and "Covers and QR codes that are yours"; the Plan list line. Review fixes I1, I2 and M1-M7 are in (`.superpowers/program/miy-review.md`).
- Next: owner review of the PR; then PR B (starting amount) and PR D (pinned note, accent, the supporter's withdrawal). Rename the "already yours" card to "Covers that move, QR codes that are yours" once animated covers merge.

# Previous task — states and feedback, PR A primitives (5 November 2026): merged into dev in #124

- Branch/worktree: `feat/states` / `.worktrees/states`, test lane 1. Merged in #124.
- Plan: `docs/superpowers/plans/2026-11-05-states.md`. PR A (Tasks 1–8) built: `Lamp`, `Slip`, `StandingWarning`, `ResultKey`/`StateLine`/`useKeyResult`, field red edge/flag/shake, `EmptySlip`/`EmptyWell`, `Steps`, the design-system States specimen and the internal 6 places.
- Next: PR B (Task 9). Task 9's money-safety-lines test must exempt `app/design-system/states-specimen.tsx`, which shows the proven lines as specimens. Task 17 (connection copy) still waits for the owner's yes.

# Verified state (5 November 2026, dev at `f85ec4d`)

Every "Current task" entry below for these branches is **merged into dev**; read them as history.

| PR   | What                                                                                               | Migration  |
| ---- | -------------------------------------------------------------------------------------------------- | ---------- |
| #112 | Dashboard data: withdrawals list, report totals, notes filter, payout's own bank                   | 0071       |
| #113 | CI: six browser-test shards                                                                        |            |
| #114 | Redesign polish: review fixes, sticky marketing header, reserved example handles, one money format |            |
| #115 | Username reservation, PR 1: staff reserve and release names                                        | 0072, 0073 |
| #116 | Bank picker: search your bank, automatic name check                                                |            |
| #117 | Social links: catalogue, Free/Pro limits, `ADULT_PLATFORM_LINKS`                                   | 0074       |
| #118 | Partner quote cache (`PARTNER_QUOTE_CACHE_SECONDS`)                                                |            |
| #119 | Live updates, PR 1 (`LIVE_UPDATES_ENABLED`, off by default)                                        | 0075       |
| #120 | CI: no Next.js compile-cache restore (it served a stale stylesheet)                                |            |

Migrations on dev run 0070 to 0075 in order. A branch that adds a migration regenerates it with drizzle-kit against current dev before its PR, after rebuilding `@tipme/contracts`: a stale build once dropped `usernames.manage` from a generated check. Never rename a migration.

**Not on dev yet:**

- `feat/make-it-yours`: the note consent tick box and the thank-you line. Built and reviewed; waiting to be pushed.
- `feat/states`: PR A, the state primitives. Built and reviewed; waiting to be pushed.
- `feat/animated-covers`: rebase on dev, review items I2 and I3, and regenerate its migration as the next number.

**Owner steps before production:**

- The reserved-handles query (`docs/runbooks/production.md`).
- Live updates: the Caddyfile and `LIVE_UPDATES_ENABLED` (same runbook, §10).
- Adult-platform links: the payment partner's written position and an acceptable-use section in the Terms.

The backlog is in `docs/agent/BACKLOG.md`.

# Current task — live updates PR 1 (5 November 2026)

- Branch/worktree: `feat/live-updates` / `.worktrees/live-updates`, with `origin/dev` at `527bce9` merged. Pushed; PR to dev open after the review rounds (`c-review.md`, `c-rereview.md`). Plan: `docs/superpowers/plans/2026-11-04-live-updates.md` Tasks 1-12 (PR 1).
- Done: the live contract, the API hub and `GET /v1/me/events` (flag `LIVE_UPDATES_ENABLED`, off by default), worker signals after the relay and the tip handler, the Caddyfile change (owner's deploy step: runbook `production.md` §10), the browser client and provider, dashboard home, tips, tip detail and moments refresh on signals, the bell folded in, the two Settings switches (migration 0075, regenerated with drizzle-kit after merging dev) and the background-tab sound.
- Report with rulings and evidence: `.superpowers/program/c-build-report.md`.
- Next exact step: owner review of the PR, then the owner's deploy steps (Caddyfile, `LIVE_UPDATES_ENABLED`). Then PR 2 (Tasks 13-15); the shared partner-balance cache landed in dev as PR #118.

# Completed task — partner quote cache (5 November 2026)

- Branch/worktree: `fix/partner-quote-cache` / `.worktrees/quote-cache`, from `origin/dev` d9de485, test lane 3. Merged into dev as PR #118. No migration.
- Built: the withdrawal quote's partner read (capability, balance, fee) is cached in Redis for `PARTNER_QUOTE_CACHE_SECONDS` (default 30, 0 = off). Every key carries a stamp of TipMe's records. A withdrawal always asks fresh. Review fixes (I-1, M-1 to M-9) are done.
- CI follow-up: job `e2e (4)` found one undersized social-link chip in the recovery test's accessibility audit. Its 44px minimum width is fixed in `globals.css`; the focused recovery E2E passes on lane 1.
- Plan: `docs/superpowers/plans/2026-11-05-partner-quote-cache.md`.

# Current task — social links (5 November 2026)

- Branch/worktree: `feat/social-links` / `.worktrees/social-links`, from `origin/dev` d0325dd. Migration regenerated after merging dev (see the PR).
- Done: the link catalogue (14 Free sites, 9 Pro, link pages refused); Free and Pro limits enforced on the server, under a row lock; lapsed Pro hides extras and keeps them; Your links editor; the public link row and featured key; the dated decision in `docs/00-DECISIONS.md`. Plan: `docs/superpowers/plans/2026-11-05-social-links.md`.
- Not done: press counts per link (needs D-07). Report: `.superpowers/program/social-build-report.md`.
- Next exact step: review, then the PR to dev.

# Current task — bank picker (5 November 2026)

- Branch/worktree: `feat/bank-picker` / `.worktrees/bank-picker`, from `origin/dev` (merged at `e0535cb`), test lane 3. Not pushed. No API, contract, database or migration change.
- Built: the Get paid card's search-your-bank combobox (A) with popular keys by code, A to Z and More banks, a full-screen sheet on phones, and the name check on its own (C), once per bank and number, with Check again only after a failure. The card's three "payment provider" messages say "our payment partner". Plan: `docs/superpowers/plans/2026-11-05-bank-picker.md`.
- Next: the owner reviews the `Get paid` group in `review-screens/index.html`, then push and open one PR to `dev`. Build report: `.superpowers/program/bank-build-report.md`.

# Current task — dashboard data (5 November 2026)

- Branch/worktree: `feat/dashboard-data` / `.worktrees/dashboard-data`, from `origin/dev` with `feat/e2e-lanes` merged. Not pushed. Migration 0071 (one index).
- Built: `GET /v1/me/withdrawals` (paged, with the bank each went to), `GET /v1/me/tip-totals`, `note=with` on `/v1/me/tips`, `bank` on activity rows; the Withdraw, Home, Tips and weekly-report screens use them. The tips list cursor now keeps microseconds.
- Next: owner says to push, then one PR to `dev`. Plan: `docs/superpowers/plans/2026-11-04-dashboard-data.md`.

# Current task — database connection budget (2 November 2026)

- Branch/worktree: `fix/db-connection-budget` / `.worktrees/db-budget`, from `origin/dev`. Pushed; PR to dev open. No migration.
- Each API copy and worker now sizes its pool from the server's `max_connections`, with both colours counted, and resizes with no restart. Budget, numbers and checks: `docs/runbooks/remote-database.md`. Full report: `.worktrees/db-budget-report.md`.
- Next: owner reviews the PR; run the runbook's `backend_type` query on production to replace the margin's assumption. Admin roles (#98) is merged into this branch, and the staff lock now follows the pool size. Review findings: `.worktrees/db-budget-review.md`.

# Current task — admin roles, final review fixes (2 November 2026)

- Branch/worktree: `feat/admin-roles` / `.worktrees/admin-roles`, not pushed.
- Done: I1, I2, M1-M10 from `.superpowers/sdd/2026-11-01-admin-roles/final-findings.md`, Task 7 M1-M4 tests and a mutation proof of the race tests. Report: `.superpowers/sdd/2026-11-01-admin-roles/final-fix-report.md`.
- C1: merged from dev (PR #97). The Pages card now reads whether the issue holding a freeze is open.
- `@alone` tests are now their own run: `E2E_ALONE=1 playwright test`, or `pnpm test:e2e --alone`; `pnpm test:e2e` runs the suite and then them.
- Next exact step: the PR. Owner rulings stay open: see the spec header.

# Current task — admin roles Task 7 (2 November 2026)

- Branch/worktree: `feat/admin-roles` / `.worktrees/admin-roles`.
- Done: the screens on `/ops`: People, Roles, Approvals, a menu from permissions, a fresh-code prompt on every admin call, waiting and acted-alone wording on every gated action, and pending approvals, staff activity and the switch on the Overview. Releasing a freeze is one person with a fresh code again (spec 6.5). No decision is approved by this work.
- Tests tagged `@alone` revoke all staff and some change the global switch, so they have their own Playwright project: run them alone (superseded: see the entry above).
- Task 7 fix round 1 and Task 8 (`docs/runbooks/admin-roles.md`) are done, with origin/dev merged: this branch's migrations are now 0064-0070.
- Next exact step: review, then merge with the payouts plan.

# Current task — admin roles Task 6 (2 November 2026)

- Branch/worktree: `feat/admin-roles` / `.worktrees/admin-roles`, with `origin/dev` merged (this branch's migrations are now 0062-0068).
- Done: every name in `SERIOUS_ACTIONS` is registered in `serious-actions-registered.ts` and its route goes through the approval engine. Provider reads happen in `prepare`, before the transaction. Evidence and open questions: `.superpowers/sdd/2026-11-01-admin-roles/task-6-report.md`.
- Not done: the screens don't yet handle a route's `202 { requestId }` (Task 7). No decision is approved by this work.
- Next exact step: review Task 6, then Task 7.

# Current task — merge compact tip card with dev (2 November 2026)

- Branch/worktree: `feat/compact-tip-card`. Existing PR #96; merged current `dev` after resolving the continuity-document conflicts. The merge commit is ready for publication.
- Built: shorter card, keys with exact amounts and no lone key (`keyLayout`), full-width Other field, one disclosure, one trust line, partner wording moved to the page foot, celebration in the identity column with a tick box, closest-to-₦2,000 preselect, sticky only while the panel fits the window. Rulings are in `docs/design/DECISION-LOG.md`, 2 Nov.
- Tests: `tests/e2e/tip-card.spec.ts` (stand-in API, browser calls answered in the test) and `tests/e2e/moments.spec.ts` (real stack, paid tip counted).
- The Linux profile baselines are present. PR head `49673cd` passed CI before this merge; validation for the merged commit is pending. Next: publish the merge commit and check its CI on the existing PR.

# Current task — takeover freeze, second report (2 November 2026)

- Branch/worktree: `fix/takeover-freeze-second-report` / `.worktrees/freeze-fix`, from `origin/dev` at `a232891`. Committed, not pushed.
- Finding C1: a report after the takeover issue closed, with another hold issue open, was answered `already_frozen` on the closed issue, and closing the other issue then lifted the freeze. Now it opens a new issue, moves the hold to it and alerts staff. No migration. Full report: `.worktrees/freeze-fix-report.md`.
- Next: owner reviews the PR; run the report's read-only detection queries in production only if the owner chooses to. Admin roles (#98) is merged into this branch, and the staff lock now follows the pool size. Review findings: `.worktrees/db-budget-review.md`.

# Current task — withdrawal hold clock skew (2 November 2026)

- Branch/worktree: `fix/hold-clock-skew` / `.worktrees/hold-clock`, from `origin/dev` at `53edd1c`. Committed, not pushed.
- A hold's release and a Resume now take the database's clock, and "mark failed" for a payout never tried measures its age there. No migration. Full report: `.worktrees/hold-clock-report.md`.
- Next: owner reviews and opens the PR; `feat/admin-roles` carries the same two lines and will merge over this. Run the report's read-only detection query in production only if the owner chooses to.

# Current task — home page LCP, second pass (2 November 2026)

- Branch/worktree: `fix/home-lcp-2` / `.worktrees/home-lcp-2`, from `origin/dev` at `010ed89` (`fix/home-lcp` and `.worktrees/home-lcp` already existed from the Sentry pass and were left alone). Committed, not pushed.
- Production run `41364449589` still measured `/` at 2908 ms after the Sentry deferral. Its trace: the HTML's wait was 1197 ms, so every subresource started at about 1400 ms, then the 50 KB portrait shared the link with about 260 KB of fonts, CSS and JS.
- Changed: the home portrait's `sizes` caps the phone width at 18rem (a 412 px, 2.625x phone now gets the 828 px candidate, 32 KB, instead of 960 px at 50 KB), and `images.deviceSizes` stops at 960, the portraits' real width. Measured: local median 1484 to 1124 ms; for-creators unchanged.
- Not enough on its own: the CI trace puts the portrait's start about 1230 ms later than local, so this predicts about 2.5 s there. The HTML wait is the larger cost and is not changed here. Next: see the report in the final hand-back; do not raise the 2000 ms budget.

# Current task — production release-check LCP (1 November 2026)

- Branch/worktree: `fix/home-lcp` / `.worktrees/home-lcp`, based on `origin/main` at `26c324e`; changes are uncommitted.
- In run `41289039816`, the final relevant deploy job successfully shipped `26c324e` and then failed the read-only check: 2 tests passed, the preview-only test skipped, and `/` LCP failed at 2936 ms against the 2000 ms budget. Other recorded deploy attempts failed at `Ship and deploy`.
- Moved the browser Sentry SDK out of the initial client imports in `instrumentation-client.ts` and `global-error.tsx`. Early browser and error-boundary exceptions are buffered (maximum 10) and replayed once Sentry initializes after `load`; initialization failures log only a fixed, provider-safe warning.
- Verified: Sentry's 477,910-byte SDK chunk is absent from the 13 initial homepage script chunks; local throttled LCP (150 ms latency, 1.6 Mbps, 4x CPU) was 872–932 ms across five cold contexts. Web build with a dummy DSN, typecheck, lint, formatting and all 90 web tests passed.
- No deployment or payment operation was initiated by this code task; the code changes are uncommitted with no push or PR. The local branch is based on `main`, while `origin/dev` is at `25eca34`; align with the normal dev-to-main release flow before opening a PR.
- Next exact step: review the patch and select a dev-based branch/PR path; after owner merge and deployment, rerun the read-only production release check. Do not change the LCP threshold or enable live payments.

# Current task — staging reusable-workflow permission fix (1 November 2026)

- **Correction (1 Nov):** #75/#76 granted only `statuses: read`, and staging run `41275075923` still had a startup failure on `main` with them. `record-tested-tree` in `ci.yml` requests `statuses: write`, and GitHub validates every job of a called workflow, even skipped ones. The caller now grants `statuses: write`, and `scripts/workflow-contracts.test.mjs` checks every CI job, not only `changes`. It takes effect only once on `main`, because `workflow_run` uses `main`'s file.
- Branch/worktree: `chore/sync-main-into-dev-after-75` / `.worktrees/sync-main-dev`, from `origin/dev` at `c92bb38`.
- Failure: staging runs `41270562653` and `41270824881` stopped at workflow validation, before jobs started. The reusable CI `changes` job requests `statuses: read`, but the staging caller granted only `contents: read` and `pull-requests: read`.
- Fix implemented: grant `statuses: read` at the reusable-workflow call and enforce the caller/callee permission contract with `scripts/workflow-contracts.test.mjs`. The regression was observed failing with the missing permission before the fix and passing after it.
- Production run `41270923950` then failed by design because this file tree had no full staging pass. Do not override that gate; deploy staging successfully first.
- Verified after building the fresh worktree: `pnpm build` (10/10), `pnpm test` (154/154 script tests and 20/20 Turbo tasks), `pnpm lint` (17/17), `pnpm typecheck` (17/17), `pnpm format:check`, and `git diff --check` passed. The first sandboxed `pnpm test` attempt was invalid because packages were not built and localhost listeners were denied; it was rerun after the build with localhost permission.
- PR #75 placed the fix on `main`, and PR #76 then placed the same fix on `dev` to restore the required `feature → dev → main` flow. This sync merges `main` history back into `dev`, resolving only the duplicate continuity notes, so the next `dev → main` PR is mergeable. No deployment, environment change or payment operation was performed; deploy staging and obtain a full pass before retrying production.

# Current task — handoff (31 October 2026)

The agent that built the mail platform, the WAL retention coordinator and the live-pilot design handed over. The full state, the priorities and the commands are in `docs/agent/HANDOFF.md` → "Current handoff — mail platform, staging backups and the live pilot".

Start with **2A**: confirm the retention coordinator runs on staging, propose the lighter staging backup settings the owner asked for, post the dry-run report, and switch to apply. Then **2B**: release-check enrolment, an owner action. Then **2C**: mail Tasks 25–26 and the ZeptoMail domain.

# Current task — faster Bachs confirmation (28 October 2026)

- Branch/worktree: `feat/confirm-on-return` / `.worktrees/confirm-on-return`, from `origin/dev`.
- Found: Bachs never delivered staging's payment events (`GET /v1/webhooks/events`: `attempts: 0`); the only deliveries were six hand redeliveries of one crypto event, answered 400 (#36). The webhook subscription is a Bachs dashboard setting for the user.
- Added: the receipt's status request asks Bachs directly (`claimReceiptCheck`, at most every 4 s per tip, one UPDATE claim so parallel tabs ask once); staging's worker checks every 20 s from 45 s old (was 60 s from 120 s). Runbook: the three confirmation paths and the webhook subscriptions Bachs needs.

# Current task — staging worker cannot reach Bachs (28 October 2026)

- Branch: `fix/staging-worker-egress`, from `origin/dev`.
- Staging tips paid through Bachs stayed "Still checking": the worker sat only on Compose's `internal` network (no internet route), so every status check failed with `BachsTransportError` ("response was not received"), counted as `errors: 4` per run and never logged. Found on the server (read-only): the same check succeeds from the API container and from a laptop with staging's exact build `b9701fe`.
- Fix: the worker joins `edge` as well; reconcile reports failed checks by kind (`error_kinds`). Once deployed, the three paid ₦1,000 tips confirm on the next run; the ₦2,000 checkout was never paid.

# Current task — release check on the Bachs sandbox (28 October 2026)

- Branch/worktree: `ci/release-check-bachs` / `.worktrees/ci-faster`, from `origin/dev` at `9fc7f23`.
- Staging runs `PAYMENT_PROVIDER=bachs-sandbox` (the user's decision); every staging release check since 16:12 on 27 October waited 5 minutes for a pretend checkout and failed. `GET /health/release` now names the payment provider. On Bachs the full check verifies the new page's "can't receive tips just yet" and the owner's notice, tips the standing page `@release_bachs` until Bachs' sandbox checkout opens (no payment, by the user's decision), and skips the pretend-only mismatch and withdrawal steps. `scripts/release-check.mjs` refuses in seconds when that page is missing or cannot take tips.
- Not yet exercised against staging: `@release_bachs` must be created by hand (runbook), and GitHub Actions is blocked by billing.

# Current task — faster CI (27 October 2026)

- Branch/worktree: `ci/faster` / `.worktrees/ci-faster`, from `origin/dev` at `c3e5952`.
- Before: about 7 minutes per push, set by `integration` (70 files one at a time, 303 s) and `e2e` (88 tests on one worker, 3.9 min) on 2-core runners (private repository).
- Integration files now run in parallel: `prepareTestTemplate` migrates `tipme_it` once, and with `TIPME_TEST_TEMPLATE` set each test process works in its own copy (`openTestDatabase`); `scripts/test-integration.mjs` runs them (`TEST_CONCURRENCY`, `TEST_SHARD`) and drops the copies. CI splits integration and e2e into three shards each, moves the load test and the OpenAPI check into their own jobs, reuses Turborepo results between runs, and skips integration, load and e2e on documentation-only pull requests.
- Verified locally: the new database and runner tests (seen failing first), script tests 67/67, lint and typecheck; the whole integration suite at 4 files in parallel in 142 s and 126 s (368 pass both times; the 12 backup tests fail only on macOS, where Docker cannot reach 127.0.0.1, as before); no copies left behind.

# Current task — steadier CI (27 October 2026)

- Branch/worktree: `ci/steady-builds` / `.worktrees/steady-builds`, from `origin/dev` at `c7e6612`.
- Fonts: Manrope and DM Serif Display now ship in `apps/web/src/fonts/` (OFL, Latin and Latin Extended, WOFF2) via `next/font/local`; CI run `40548134712` had failed when the Google Fonts download failed during the build.
- Load test: missed budgets (k6 exit 99) get one more run before failing (`withOneRetry` in `scripts/load-test.mjs`); the same run later missed the dashboard and profile budgets on a slow runner while the identical code measured 13 ms elsewhere.
- Verified: typography test and retry tests seen failing first; Turbopack production build passes with both fonts bundled and no Google URL in the output; the real load test passes, and with budgets scaled to 0.001 it retries once and fails with exit 99.

# Current task — public page tip readiness (27 October 2026)

- Branch/worktree: `feat/public-tip-readiness` / `.worktrees/public-readiness`, from `origin/dev` at `c7e6612`. Slice 2 of 3 of the owner-experience work (slice 1 is PR #29).
- `PublicProfile.acceptingTips` (optional; absent means true): false while new tips need the owner's own Bachs account and it isn't ready, by the same rule checkout applies (`getReadyPaymentAccount`). The profile shows "<Name> can't receive tips just yet." in place of the form.
- Cache: the owner's own setup refresh revalidates the public page at once; webhook and staff updates rely on the page cache's 30-second backstop.
- No migration. Verified: database and API readiness tests (seen failing first), web unit 56/56, API unit 36/36, typecheck 15/15, lint 15/15, OpenAPI up to date, full integration on a throwaway PostgreSQL (127.0.0.1:5434), and a browser check at 1440 and 390 px against a stand-in API (panel shown, no form, no overflow).

# Current task — owner attention (27 October 2026)

- Branch/worktree: `feat/owner-attention` / `.worktrees/owner-attention`, from `origin/dev` at `c7e6612`.
- Scope (slice 1 of 3): a "needs your attention" notice on every dashboard page plus a dot on the tab that leads to the fix (`apps/web/src/lib/owner-attention.ts`); the first-day checklist shows the real Bachs payment step; withdraw says up front when the balance can't be paid out (`DashboardSummary.withdrawalsAvailable`, the same rule `requestWithdrawal` enforces).
- No migration. Verified: web unit 64/64, API unit 36/36, typecheck 15/15, lint 15/15, OpenAPI up to date, integration 366/366 on a throwaway PostgreSQL (127.0.0.1:5434, database `tipme_oa`), and a browser check at 1440 and 390 px (notice, tab dot, fix link, notice clears, no overflow). The new accounts.spec E2E steps were not run locally; CI runs them.
- Next slices: the public page tells supporters before they fill the form; "people tried to tip you" count.

# Current task — Bachs gap remediation (27 October 2026)

- PR #24 is open and ready for review against `dev`. CI run `40500650198`
  passed static, security and integration but exposed 17 E2E assertions that
  still waited for the intentionally removed “receives … after fees” copy.
  The shared visitor helper and direct checkout, shell, quality, moments and
  pricing specs now wait for the concise authoritative “You pay …” total.
  Pricing coverage still checks the exact 8% and fee-free recipient outcomes
  from the quote response; those details are not restored to the supporter UI.
- Fresh checks after the E2E correction: `pnpm typecheck` (15/15), `pnpm lint`
  (15/15), `pnpm test` (55/55 root tests; 18/18 workspace tasks), Playwright
  discovery (88 tests), targeted Prettier and `git diff --check` passed. A full
  local E2E run could not start because port 4100 belongs to the active
  `.worktrees/physical-interface` API and was left untouched. The first local
  attempt also found a pre-existing partial migration in shared `tipme_test`;
  no shared database was reset or altered. Final full E2E verification is the
  clean PR runner after this correction is pushed.
- Branch `feat/provider-integrations-bachs`, continued from `ddd3f56` at the user's request. Plan: `docs/superpowers/plans/2026-10-27-bachs-gap-remediation.md`; Tasks 1–14 and rulings are recorded in `.superpowers/sdd/2026-10-27-bachs-gap-remediation/progress.md`. Current implementation head before the UI commit: `9132bcc`.
- Fixed: Bachs payments can be confirmed (callers pass the quoted TipMe share); expiry never cancels a collected-but-unsettled payment; definite 4xx checkout refusals fail cleanly (`PAYMENT_START_REJECTED`); one readiness rule with Bachs' real fee responsibility; account/capability webhooks re-read the account; withdrawals of Bachs-collected money refused (`WITHDRAWAL_UNAVAILABLE`); worker holds no webhook secret; refunds/disputes raise `payment_reversed` money issues (migration 0041); opaque Bachs IDs; `ddd3f56` compile breaks fixed.
- Verified: integration 364/364 (69 files, throwaway PostgreSQL 16 on 127.0.0.1:5434 and Redis on 6380, no shared database touched); `pnpm test` 18/18 tasks and 55/55 root tests; `pnpm typecheck` 15/15; `pnpm lint` 15/15; `pnpm format:check`; `pnpm api:openapi --check`; generated docs unchanged; `git diff --check`.
- Later sandbox checks exercised connected-account setup and checkout behavior; see the local validation record below and the plan ledger for the follow-up fixes. Full E2E remains unrun in this worktree.
- Payer-total-only tip-form UI is ready to commit with its design record and E2E expectations. Fresh validation: web unit tests 56/56, web lint and typecheck passed, and the Next production Webpack build passed. The default Turbopack build could not be used in this environment because its CSS worker was denied permission to bind a local port. No checkout or payment was submitted by these UI checks.
- Still open (live blockers): refund/dispute ledger handling, Bachs payouts, automated reserve monitoring, confirming Bachs event names/statuses with captured sandbox fixtures, a provider-neutral account interface. The stuck sandbox attempt `01a17c0b…` still needs a Dashboard check before any retry.

# Current task — recipient onboarding, business page and tip purpose (27 October 2026)

- Branch: `feat/recipient-onboarding-and-tip-purpose`, based on current `origin/dev`. PR #21 already merged and is not being reused.
- Scope: recipient onboarding guidance on the homepage/dashboard; business coming-soon and voluntary mailto interest path; navbar/copy cleanup; optional structured tip purpose through contract, API, database migration, checkout form and recipient detail; `/for-businesses` layout alignment.
- Migration `0039_tip_purpose` is additive and was not applied by this work. The Bachs branch has since been rebased onto its merge and now follows it with `0040_bachs_sandbox_recovery`; the migration-number collision is resolved.
- Earlier local checks passed: `pnpm test` (54 root tests and all 18 package tasks), `pnpm typecheck` (15/15), `pnpm lint` (15/15), `pnpm build` (9/9), `pnpm format:check`, and `git diff --check`.
- PR CI run `40424132431` exposed a stale OpenAPI file, two outdated onboarding assertions, and four desktop/mobile screenshot mismatches. Follow-up commit `94ac1ab` regenerated the OpenAPI document, corrected the assertions, and added failure-only PNG diagnostics with three-day retention.
- CI run `40426539167`: integration, security, static, Vercel, dashboard and welcome checks passed; E2E had only four visual failures. The expected/actual/diff images were reviewed at desktop and mobile. Differences were the intended purpose selector and approved navigation/footer/test-mode copy; the profile composition remained readable with no overlap. All eight Darwin/Linux visual baselines have now been refreshed.
- Verified in this worktree: `pnpm build` (9/9), `pnpm api:openapi --check`, targeted Prettier, `git diff --check`, Playwright discovery (4 onboarding tests), and the focused visual specs (4/4) after updating Darwin snapshots. Linux baselines were taken from the reviewed CI actual images. Full local E2E was not run because the normal port 4100 API belongs to `.worktrees/physical-interface`; it was left running and untouched. The focused visual run used the built PR web app and read-only local API; no database reset occurred.
- CI run `40431576309` passed after the code/baseline updates; final-head run `40432964292` also passed E2E, integration, static, security, and Vercel. PR #23 was subsequently merged into `dev` at `da0c62a`.
- No migration was applied and no payment operation occurred. The only deployment was the PR preview. The full E2E suite passed in CI; local full E2E remains unrun because port 4100 is occupied by the active API in `.worktrees/physical-interface`.

# Current task — Bachs sandbox integration safety and routing (26 October 2026)

- Branch/worktree: `feat/provider-integrations-bachs` /
  `.worktrees/provider-integrations-bachs`, rebased onto `origin/dev` at
  `da0c62a`. The rebase completed without remaining conflicts; commits
  `0084177` and `788bd28` contain the accepted sandbox-funds-flow ADR and
  implementation. Draft PR #24 is open against `dev`; the branch is published.
- The typed Bachs REST adapter, recipient-account persistence, one-shot
  checkout-start claim, durable `UNKNOWN` outcome, signed webhook correlation,
  API account/onboarding/webhook routes, and audited staff recovery workflows
  are implemented in this worktree. Recovery covers ambiguous checkout IDs and
  recipient-account creation; it never retries provider writes or manually
  marks payments paid.
- Reconciliation, expiry and staff re-check now resolve provider adapters by
  the persisted attempt/payout provider. A focused database integration test
  covers historical mock/Bachs attempt routing.
- Checkout recovery requires a matching open issue, a dashboard-found checkout
  ID, an authoritative Bachs read, and exact expected amount/currency. Not-found
  or mismatch remains `UNKNOWN` and unlinked. Account recovery requires verified
  recipient email, staff attestation to dashboard identity/fee settings, and a
  successful server-side account fetch; payouts stay disabled.
- **Bachs sandbox is selectable in test/preview only** (user-approved).
  Production still rejects it, credentials need `sk_sandbox_`, and
  `PAYMENTS_LIVE_ENABLED` remains literal `false`. Checkout UI and recipient
  onboarding card were updated; see HANDOFF.md.
- Product-owner UI follow-up (27 October): the public tip quote now displays
  only the exact payer total. Fee breakdown, recipient net, and policy-version
  copy are removed; the API quote and payment calculations are unchanged. This
  conflicts with PRD v1.1's fee-treatment disclosure requirement; revisit before
  enabling real payments.
- Verified the UI change with `pnpm --filter @tipme/web test` (55/55),
  `pnpm --filter @tipme/web lint`, `pnpm --filter @tipme/web build`,
  `pnpm typecheck` (15/15), targeted ESLint/Prettier, and `git diff --check`.
  A local browser smoke on Ada's profile selected NGN 5,000 and showed only
  “You pay NGN 5,000.00”; no checkout was submitted. E2E was not run because
  its global setup resets `tipme_test`.
- Migration `0040_bachs_sandbox_recovery` now follows merged
  `0039_tip_purpose`, combining the Bachs schema and issue-kind changes while
  preserving the custom transition trigger. Superseded Bachs migration files
  were removed; Drizzle generation reports no schema drift.
- Staging Compose now forwards Bachs sandbox credentials to both API and
  worker, and forwards `RELEASE_KIND` to the worker. The staging env example,
  runbook, ADR, OpenAPI/access-control docs, and webhook-signature regression
  test were reconciled.
- Bachs has no checkout lookup by TipMe reference/idempotency key and its
  successful idempotency cache is limited to 24 hours. Unknown writes are never
  retried. Bachs payouts remain unsupported; recipient onboarding UI now exists
  on dashboard settings.
- Live payments remain blocked by D-01 through D-07, written provider approval,
  legal/risk review, and reconciliation of Bachs direct-charge
  merchant-of-record behavior with the proposed custodial model in ADR-0006.
- At implementation/CI time, no Bachs credentials or provider API requests were
  used; adapter tests used fake transport. See the local sandbox validation
  below for the later operator-approved test. Resend/auth work is outside this
  task; D-11 remains open.
- Verified after the CI fixes: `pnpm build` (9/9), `pnpm typecheck` (15/15),
  `pnpm lint` (15/15), `pnpm format:check`, `pnpm test` (55 root tests and
  18/18 workspace tasks), CI-pinned Gitleaks (102 commits scanned, no leaks),
  and `git diff --check` passed. Targeted integration tests passed 23/23 on a
  disposable local PostgreSQL container; no shared or staging database was
  reset. The full integration suite was not run locally.
- Moved the PostgreSQL-dependent recovery test into `tests/integration/`,
  corrected the mismatched provider-reference assertion, narrowed the
  historical Gitleaks exception to one fingerprint, and refreshed all four
  Darwin/Linux profile snapshots. Focused visual Playwright passed 4/4;
  Darwin snapshots used a temporary config and read-only requests to the
  existing local API. Linux snapshots use the reviewed CI actuals.
- CI run `40452019057` passed static, security, integration and E2E on
  implementation commit `141f100`; the Vercel preview also passed. PR #24
  remains open and draft.

## Local sandbox validation (27 October 2026)

- Copied the user's ignored root `.env` and `apps/web/.env.local` into this
  worktree; both are mode `0600`. The root `WEB_ORIGIN` is `http://localhost:3001`
  because another local Node process already owned port 3000. No secrets were
  printed or tracked.
- `pnpm build`, `pnpm db:migrate`, and `pnpm db:seed` passed. The local
  `tipme_local` database is on the existing shared local Postgres container
  (Compose project `tipme`); it was migrated and seeded, not reset. Existing
  local Redis was reused.
- Local web is left running at `http://localhost:3001`, API at
  `http://localhost:4000`, and the Bachs-configured worker is running.
  `/health` and `/@ada` returned HTTP 200. Browser smoke completed recipient
  sign-in using the pretend inbox, confirmed a synthetic local email, and
  created a sandbox recipient account; the API returned `ACTIVE` with charges
  enabled.
- Guest quote creation returned HTTP 201. One Bachs checkout-start attempt
  returned HTTP 503 `PROVIDER_OUTCOME_UNKNOWN`; the API logged `BachsApiError`.
  Attempt `01a17c0b-8042-7715-9858-156eb54b83fb` is durably `UNKNOWN`, has no
  provider reference, and its tip remains `AWAITING_PAYMENT`. The worker opened
  a `payment_unresolved` issue. No card details were entered and no payment was
  submitted; the Bachs sandbox API was contacted for account setup and checkout
  initialization. No live payment, staging change, or production change.
- The exact Bachs HTTP status/provider code was not logged, so the checkout
  failure's cause is unresolved. Do not retry this attempt or create another
  checkout until the open issue is checked against the Bachs sandbox dashboard
  and resolved through the authoritative recovery flow. The provider adapter
  has no lookup by TipMe operation reference.
- Tracked Next.js dev-generated changes were reverted; no application source
  change remains. `git status` was clean before this continuity update.

- Next exact step: inspect the open `payment_unresolved` issue and the matching
  Bachs sandbox dashboard record for the attempt above. Do not retry its
  checkout. Keep live payments disabled and PR #24 unmerged until the outcome
  and error cause are understood.

# Current task — Production countdown for usetipme.xyz (26 October 2026)

- Branch: `feat/production-countdown`, isolated in `.worktrees/profile-composition`.
- Delivered: strict server-only launch parsing, pre-launch rewrites with no-store
  headers, automatic release at `2026-10-26T23:00:00Z`, accessible countdown,
  physical/editorial responsive styling, social image, telemetry suppression and
  focused browser coverage.
- No Vercel setting, production domain or live deployment has been changed.
- Rebased onto current `origin/dev`; the branch is now 6 commits ahead and 0
  behind.
- Verified on the rebased branch: `pnpm test` (54 root tests plus 18 package
  tasks, including 55 web tests), `pnpm lint`, `pnpm typecheck`, `pnpm build`,
  `pnpm format:check`, and focused countdown Playwright (3/3).
- Whole-branch review found the root `/opengraph-image` was rewritten during the
  countdown. It is now exempted and covered by both unit and browser regression
  assertions; web tests, lint, typecheck, production build and focused
  Playwright (3/3) pass with the fix.
- `pnpm build` passed (9/9 tasks; cache hits). The earlier uncached Webpack
  production build also passed. The focused browser run covers axe, 320px
  reflow, reduced motion, headers, metadata, route preservation and exemptions.
- Visual inspection: 320px and 1440px captures both match the approved direction
  and have no horizontal overflow.
- No production settings or deployment have changed. Production API origin is
  still a separate unresolved launch dependency.
- PR #21 was merged into `dev` on 26 October 2026. Production deployment and
  API configuration remain separate.

# Previous task — PR #19 Linux visual baselines (26 October 2026)

- CI confirmed the branch needed Linux-only screenshots in addition to its Darwin baselines. The first container-generated PNGs were visually sound but did not match GitHub's Ubuntu runner.
- The temporary snapshot-capture run `40261761860` passed its four targeted visual tests in update mode and uploaded the runner-generated baselines. Those four images have been reviewed; their composition matches the app and no source or test behavior changed.
- The temporary workflow instrumentation has been removed; the normal `pnpm test:e2e` command is restored. The four Linux images now come from the exact GitHub runner.
- Standard verification passed on commit `41c787d`: E2E 5m19s, integration 6m57s, security, static, and both Vercel previews all passed. PR #19 is open and mergeable.
- No further code changes are pending. Next step is product-owner review and merge when authorized.

# Current task — Merge dev into feat/profile-composition (26 October 2026)

- The user chose: dev wins where both branches built the same feature; keep this branch's design, CSV export, staff-set fees and fee-free grants, and no automatic rewards.
- Backend (database, domain, contracts, API) taken from dev, then: migration 0038 (`custom_fee_bps`, `fees.manage`), staff pricing endpoints under `/v1/ops/pages/:profileId/{pricing,fee,fee-free}`, a Pricing card on the admin Pages screen, CSV export, milestone rewards off, reserved handles for short links. Web: redesign merged into dev's split views (`*-view.tsx`), dev's report, photo, search and notification UI kept.
- Verification and open items: see HANDOFF.

# Current task — Buildable-now slices, part 2 (26 October 2026)

- Uncommitted on `feat/profile-composition` (after `4752f43`): profile reports (migration 0030), CSV export, email preferences (0031), profile photos (0032) with staff removal, the staff account page's photo, and fixes found in a real browser: the server now strips the sRGB colour profile Chrome always embeds (every upload was refused), and `POST /v1/profiles/:handle/report` is allowed cross-origin for the web app only (every browser report failed its preflight). Photo alt text no longer calls real people "fictional". New e2e spec `tests/e2e/photos-and-reports.spec.ts`.
- Verified: integration 133/133 on throwaway containers (OpenAPI regenerated); checkout API 18/18 with a new CORS test; avatar tests 3/3 in domain (incl. a Chrome-shaped file) and 3/3 integration; domain 31/31; web 38/38; typecheck 15/15; lint 15/15; diff-check. Design-stack e2e: see HANDOFF.
- Environmental: the never-reset `tipme_design` still holds one fee-free credit for Ada from the old automatic rewards, so one checkout test shows a fee-free quote there.
- Next exact step: product-owner review, then commit (not yet authorised for this part).

# Branch publication — profile composition (26 October 2026)

- User selected `feat/profile-composition` and authorized publishing all changes in its isolated worktree. The separate `feat/physical-interface` worktree was left untouched.
- The complete worktree includes the profile composition, theme rollout, short links/wordmark, welcome flow, staff account/fee operations, and migration 0029.
- Validation: `pnpm build` passed (9/9 tasks, including Next production build and type generation); `pnpm test` passed (43 root script tests and package tests, 0 failures); `pnpm typecheck` passed (15/15 tasks); `pnpm lint` passed after fixing the two new account-page effect warnings; `pnpm format:check` and `git diff --check` passed.
- The first lint/format pass exposed two hook lint errors and four formatting issues; these were corrected, then build, lint, and format checks passed again. E2E and database integration suites were not run in this turn.

# Current task — Remaining screens (25 October 2026)

- Delivered (uncommitted, `feat/profile-composition`): `QuietScreen` for 404/unavailable/profile error plus new `app/error.tsx` and `app/global-error.tsx`; themed staging password page; recessed loading placeholders; staff charts fixed (text out of stretched SVGs); favicon from the wordmark heart. Staff pages all reviewed: axe clean, no overflow at 1440.
- Verified: web 36/36, UI 4/4, domain 25/25, governance 2/2, typecheck, lint (clean), Prettier, diff-check; e2e 57/58 with no baseline changes.
- The one e2e failure and earlier "flakes" are explained by the never-reset local `tipme_design`: Ada crossed the milestone reward, so her quote shows reduced fees (NGN 1,970.00 instead of 1,870.00), and the demo number hit the 3-codes-per-hour limit. The real suite resets its database; run full `pnpm test:e2e` on :3100/:4100 before merging.
- Next exact step: product-owner review, then commit in pieces.

# Current task — Master wordmark and /handle short links (25 October 2026)

- Delivered (uncommitted, `feat/profile-composition`): wordmark from the product owner's SVG (header, footer, share image; Nunito removed), `/handle` → 308 `/@handle` in `proxy.ts` via `shortLinkTarget`, 68 reserved handles, and a test that every single-word route/public folder is reserved.
- Verified: real HTTP checks (/ada, /Ada, ?src=qr → 308; pages and non-handles untouched); web unit 36/36, domain 25/25, UI 4/4, governance 2/2; typecheck, lint (now fully clean), Prettier, diff-check; e2e regression 53/54 with visual baselines re-accepted after inspection.
- The one failing e2e test (sign-out) is environmental: the API sends at most 3 sign-in codes per number per hour (silently), and repeated local runs on the never-reset `tipme_design` exhausted it for the demo number, so the helper read a stale code. A receipt test once stayed on "Loading your tip" right after a server restart and passed on rerun; not root-caused.
- Next exact step: before release, query the live database for existing handles that are now reserved; then commit in pieces.

# Current task — Theme rollout: remaining pages (25 October 2026)

- Delivered (uncommitted, `feat/profile-composition`): recover, verify-email, profile loading state, QR page and print view, weekly report, notification bell and toasts, staff area headings, empty state, dev inbox. Emails are plain text with no template: nothing to theme until a messaging provider is chosen (D-11).
- Verified on a clean production build: dashboard, notifications, shell, quality (axe and 320px reflow), welcome, checkout, accounts and hardening all pass (excluding the 4 tests wired to :4100/`tipme_test`). One checkout test timed out once right after a server restart, then passed 3 times. Design-system baseline re-accepted after inspection (empty-state title). Web unit 33/33, UI 4/4, governance 2/2, typecheck, lint (0 errors), Prettier, diff-check pass.
- A staff owner was granted on the local `tipme_design` database only, to review the staff pages.
- Next exact step: product-owner review; full `pnpm test:e2e` on :3100/:4100 once free; reconcile with the other agent's dashboard refactor; commit in pieces.

# Current task — Theme rollout slice 3: dashboard (25 October 2026)

- Delivered (uncommitted, `feat/profile-composition`): dashboard home recomposed (page card with "Finish setting up"), segmented navigation and filters, serif titles, black in-card actions, withdraw instrument, quieter tip proof, shared neutral notice restyled. Decisions in `docs/design/DECISION-LOG.md`.
- Verified on a clean production build (signed-in recipient with pretend tips): 58/62 of the regression set including dashboard, notifications and the first-day → tip → proof → withdrawal journey. The 4 failures are environmental: design-system baseline (re-accepted after inspection), `qr.spec` hardcodes `127.0.0.1:3100` in expected text, `reports.spec` posts to a hardcoded `:4100` (Codex's API; it failed there without effect). `moments.spec` was not run at all because it would create tips on :4100. Web unit 33/33, UI 4/4, governance 2/2, typecheck, lint (0 errors), Prettier, diff-check pass.
- Not visually reviewed: the weekly report page and QR print view (no report existed for the session).
- Next exact step: product-owner review; then run the full `pnpm test:e2e` on :3100/:4100 once free, and plan commits (font fix, profile, onboarding, public pages, dashboard). Another agent has an uncommitted dashboard refactor (`*-view.tsx` split) in the main checkout that will need reconciling.

# Current task — Theme rollout slice 2, part 2 (25 October 2026)

- Delivered (uncommitted, `feat/profile-composition`): header and footer redesigned, restrained purple button shadow (token and hover), receipt on theme, share-image text corrected ("No real payments"). Pretend checkout intentionally left neutral.
- Verified on a clean production build: 56/56 of the regression set (excluding the 4 tests wired to :4100/`tipme_test`); profile and design-system baselines re-accepted after inspection; web unit 33/33, UI 4/4, governance 2/2, typecheck, lint (0 errors), Prettier, diff-check pass.
- Next exact step: slice 3 — dashboard (home, tips, tip detail, withdraw, QR and print, reports, settings) with a gentle "finish setting up" card while the page is not live.

# Current task — Theme rollout slice 2, part 1 (25 October 2026)

- Delivered on `feat/profile-composition` (uncommitted): pages fill the screen; canvas background; public pages (home, how it works, for creators, about, legal, not found) on theme; `.tip-instrument` shared; stale copy corrected (about page needs product-owner review). Decisions in `docs/design/DECISION-LOG.md`.
- Verified on a clean production build: 56/56 of the regression set (excluding the 4 tests wired to :4100/`tipme_test`), design-system baselines re-accepted after inspection (canvas, label case), profile baselines unchanged; web unit 33/33, UI 4/4, governance 2/2, typecheck, lint (0 errors), Prettier, diff-check pass.
- Next exact step: slice 2 part 2 — tip status/receipt and the pretend checkout page; then slice 3 (dashboard).

# Current task — Theme rollout slice 1: shell and onboarding (25 October 2026)

- Same branch/worktree (`feat/profile-composition`), uncommitted, on top of the approved profile work. Design: `docs/superpowers/specs/2026-10-25-theme-rollout-design.md`; decisions in `docs/design/DECISION-LOG.md`.
- Delivered: themed header/footer (single "Create your page" action; guest actions hidden on dashboard routes via CSS), sign-up/sign-in as an editorial stage plus floating card with sign-up progress, handle step with live link preview and corrected copy (renames are possible; real host instead of `tipme.app`, also in Settings), and `/dashboard/welcome` (greeting, three skippable steps with live preview, server-confirmed go-live, share). Claiming a handle now lands on the welcome. Elevation roles promoted to UI tokens.
- Verified on a clean production build (:3300/:4300, `tipme_design`): welcome 3/3; accounts + hardening + welcome 8/10 (2 failures read Codex's :4100 API or `tipme_test` directly — environment; the cache-backstop test's UPDATE matched no rows there); shell + quality (axe, 320px reflow, nav) all pass; checkout 17/17 excluding the 2 DB-coupled tests; profile and design-system baselines re-accepted after inspection (header/footer change). Web unit 33/33, UI 4/4, governance 2/2, typecheck, lint (0 errors), Prettier, diff-check pass.
- Next exact step: product-owner review of slice 1; then slice 2 (public pages, tip status, pretend checkout). Run full `pnpm test:e2e` once :3100/:4100 are free. Never point DB-coupled e2e tests at another agent's database.

# Current task — Design Correction Directive 001: profile recomposition (25 October 2026)

- Branch `feat/profile-composition` in worktree `.worktrees/profile-composition`, from `bead3e5` (`feat/physical-interface`). Isolated because `.worktrees/physical-interface` had live uncommitted edits by another agent (Antigravity, 11:09–11:18; dev server :3100) and Codex owns API :4100 / `tipme_test`. Their WIP (incl. hardcoded fake tags and a status-page restyle) is untouched; a copy of that diff was saved outside the repo.
- Rejected screenshot root cause: :3100 `next dev` had no API origin, so it read the main checkout's stale dev DB (no portrait). Separately, font tokens never resolved (next/font variables on `<body>`, tokens on `:root`) — every page rendered in default fonts.
- Delivered: portrait-led overlapping composition (desktop) and sequenced mobile; RecipientPortrait/RecipientIdentity split; matted monogram fallback; compact profile-scoped tipping instrument (₦ keys, black action, recessed quote); font variables moved to `<html>`; AvatarImage uses eager/high-priority loading (Next 16 deprecates `priority`) and no setState-in-effect; Concept A stored under `docs/design/reference/` with provenance; decisions logged.
- Round 2 (same day): composition constrained to measured Concept A proportions; recessed keys; small panel title; optional name/remember behind a disclosure on the profile only (e2e helpers open it). Verified on a clean production build: 48 passed, 2 DB-coupled failures as before; profile baselines re-accepted after inspection; design-system baseline unchanged and passing. Turbopack reused stale CSS from `.next/cache` after Python-written edits, in both dev and build; delete `apps/web/.next` before trusting a rebuild.
- Uncommitted. Next exact step: product-owner visual review against Concept A, then decide commit/merge relative to `feat/physical-interface` and the other agent's WIP.

# Current task — Physical Interface planning (25 October 2026)

- Branch: `feat/physical-interface` in isolated worktree `/private/tmp/tipme-physical-interface`, based on committed revision `0ee4c3c`.
- User approved the supplied three-column board as the high-fidelity UI target: 60% Physical Interface, 30% Editorial Interface, 10% Playful Interface.
- Completed a read-only audit and wrote the approved design specification plus implementation plan. No production UI, payment behavior, contract, migration, or runtime configuration changed.
- Baseline setup: `pnpm install --frozen-lockfile`; clean artifacts restored with `pnpm build`.
- Baseline verification: `pnpm test` passed after build with 42/42 script tests and all 17 Turbo tasks successful. The first pre-build sandboxed run failed because `dist` artifacts were absent and loopback binding was denied; those were setup limitations, not product failures.
- Awaiting plan review and execution-method choice before implementation.
- Fresh builder-readiness review found and the plan now resolves test-script, screenshot-ordering, seeded-portrait, edge-fixture, success-state, and D-09 approval gaps. The original board image still needs to be copied into repository custody before final parity can be approved.
- Next exact step: review `docs/superpowers/specs/2026-10-25-physical-interface.md` and `docs/superpowers/plans/2026-10-25-physical-interface.md`, then execute Task 1 test-first.

# Previous task — Slack deployment notifications & fix summaries (23 October 2026)

# PR #18 — Staging Compose validation failure (25 October 2026)

- CI's placeholder-only Compose validation failed because the staging example intentionally leaves secrets blank, while `${VAR:?}` treats unset and blank values as errors.
- Added test-only values to the workflow for every required secret, including the separated Postgres roles. Kept the example file blank and Compose's deployment-time required-variable guards unchanged.
- Local equivalent of the workflow's `docker compose ... config --quiet` passed; Prettier and `git diff --check` passed.
- No deploy, staging/production change, or real credential was used. Next step: let PR #18 checks rerun after push.

# Slack deployment notifications & fix summaries — 23 October 2026

Added Slack deployment notification integration via incoming webhook. Formats release outcomes and automatically parses Conventional Commits to extract categorised bug fixes (`fix:`), product updates/features (`feat:`), and version details with direct links to the web app, API, and commit/run URLs. Integrated into `.github/workflows/deploy-staging.yml` and documented in `docs/runbooks/staging-setup.md`. Requires repository/environment secret `SLACK_WEBHOOK_URL` (gracefully skips if not configured).

# CI rename redirect assertion — 22 October 2026

- Active branch: `feat/hardening`, based on `5e18764`. The primary `dev` worktree is untouched.
- Reproduced CI run `39768906443` locally: the rename succeeds, but the test reads the URL synchronously after `goto`, before the streamed redirect finishes. The trace shows successful requests to the renamed URL between repeated visits to the old URL.
- Changed only `tests/e2e/hardening.spec.ts`: use Playwright's retrying `toHaveURL` before retrying navigation, and assert `?src=qr` is preserved. Existing page-content and old-handle reservation assertions remain.
- Verification: original assertion failed locally; corrected rename test passed 5/5 repetitions. Targeted Prettier, ESLint and `tsc -p tsconfig.tools.json` passed. Full `pnpm test:e2e` passed: fresh build and 64/64 tests (56.5s), exit 0. `git diff --check` passed.
- No application, payment, migration, environment or deployment settings changed.
- Next exact step: push this narrow fix to `feat/hardening` and verify the new GitHub Actions run. Do not merge or change staging routing as part of this fix.

# Staging web deployment — 21 October 2026

User confirmed dev → staging.usetipme.xyz; main → www.usetipme.xyz. Latest dev trigger commit 0b074fc is empty and Vercel marks it Skipped — Not affected. Adding an app-scoped deployment note to create an affected preview build; verify Vercel and the custom domain after push. No application behavior or domain mapping changed.

# PR-010 status (release rehearsal and staging) — 20 October 2026

PR-010 is built, proven on a local copy of the staging stack, reviewed and fixed. Evidence: `docs/PR-010-VERIFICATION.md`, ADR-0011; ledger `.superpowers/sdd/2026-10-19-pr010/progress.md`.

- **Committed, not pushed:** branch `feat/pr-009-010-admin-release` (from the hosting session's `feat/free-private-demo`): one commit with the PR-009 review fixes, one with PR-010.
- **Waiting on the user:** the VPS (then `docs/runbooks/staging-setup.md`), DNS and the Vercel project. The free Render/Neon demo was "just a test", not staging.
- **Failures owned by the concurrent hosting session:** hero-copy e2e, preview-gateway unit test, unformatted files.
- **Next exact step:** the user decides whether to push; then provides the VPS for wiring in. Stop before any new PR.

# PR-009 status (admin, issues, analytics) — 19 October 2026

PR-009 implementation, final review and review fixes are done; evidence in `docs/PR-009-VERIFICATION.md`, ledger `.superpowers/sdd/2026-10-19-pr009/progress.md`.

- The two review fixes (ops lockout under parallel codes; pause-reason warning) are committed on `feat/pr-009-010-admin-release`. The whitespace-only reformat of the hosting session's `globals.css` and `brand.tsx` was reverted.
- The PR-009 gate is green except failures from the concurrent hosting session's files (format, preview-gateway unit test, hero heading e2e).
- PR-009 deferred minors await the user's decision.

# Current task — free private demo deployment

19 October 2026: user chose a private demo with pretend payments and free hosting only. Wants the app online. No hosted resources provisioned yet.

- Proposed: one Render free web service containing web/API/worker behind a shared-password gateway, Neon free Postgres, Render free Key Value. Pending feasibility test and user response on accounts and demo limitations.
- Free Render sleeps after 15 minutes idle; background jobs pause. Free Key Value loses state on restart. Neon compute allowance must be monitored; worker polling can keep the database awake.
- Must validate combined service memory against the free instance, protect every public entry point, keep real payments disabled, and add an explicit hosted-preview mode rather than exposing development mode.
- Docker is available locally; Postgres, Redis and Jaeger healthy. No deployment configuration or application code changed yet.
- Next exact step: confirm Render/Neon account availability, settle proposed preview design, then implement and test the deployment slice. Account secrets must not be pasted into chat.

## Previous task record

# Current task — Git import and hosting assessment

19 October 2026: user authorized repository inspection, Git setup, logical commits and push. No hosting deployment is authorized or performed in this task.

- Initialized main; no prior Git history existed. Six logical import commits are complete; final worktree verification was clean.
- Existing PR-009 source is present; the prior active-task status below is stale. Preserve it; do not restart or claim PR-009 complete.
- See docs/HOSTING-ASSESSMENT.md for hosting blockers and current verification.
- User authorized pushing to their account. Created private https://github.com/TheSaviourEking/Tipme and pushed the six import commits; main tracks origin/main.
- Next exact step: agree hosting budget, domain and preview scope, then scope deployment readiness. No hosting deployment performed.

## Prior task record (historical)

# Active task

PR-003 to PR-008 are complete.

- PR-008 evidence: `docs/PR-008-VERIFICATION.md`. The ledger, with every ruling and deferred minor, is `.superpowers/sdd/2026-10-19-pr008/progress.md`. See also ADR-0003, ADR-0009 and the ADR-0006 addendum.
- Earlier evidence: `docs/PR-003-VERIFICATION.md` to `docs/PR-007-VERIFICATION.md`. Ledgers are under `.superpowers/sdd/`.

## Still open

- PR-008 deferred minors (ledger, `Final: minor (deferred)`), awaiting the user's decision.
- Whether expiring a tip the provider still reports as `pending` is right for a real provider (revisit with ADR-0004).
- D-03 (provider), D-04 (custody), D-05 (fees and promotions), D-06 (recipient verification) and D-08 (messaging providers) remain OPEN. All money, rewards and deliveries are pretend.

## Next exact step

Stop. PR-009 (analytics and ops view) needs explicit authorisation.

## Navbar, "test mode" copy and tip purpose (uncommitted)

- Navbar: "For individuals" (still `/for-creators`) and "For Businesses" (new `/for-businesses` coming-soon page, replacing "See a demo page").
- "Pretend" wording replaced with neutral "Test mode" across web copy; real payments remain unapproved, so a test-mode notice stays.
- Structured optional tip purpose: contracts `tipPurposes`, `tips.purpose` column + migration `0039_tip_purpose` (not applied to any database), form select, recipient tip detail.

## Recipient onboarding path (uncommitted)

- Homepage clarifies that Ada is a fictional demo, surfaces the create-page action, and explains the three recipient setup steps. The portrait caption is constrained so the overlapping tip panel does not cover it.
- The first-day dashboard now guides recipients through profile details, publishing, and sharing tools, with a payment/payout step clearly marked unavailable pending provider and funds-flow approvals.
- Business page copy states that business accounts are not open and no launch date has been announced; it links to individual signup and provides a mailto draft to `usetipme@gmail.com`. Submissions are not stored by TipMe; the visitor must send the draft.
- The separate Bachs branch has sandbox account onboarding, but it is not integrated into this UI branch; no live payout flow is represented here.
