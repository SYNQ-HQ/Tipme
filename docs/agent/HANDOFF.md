# Current handoff: Transactions, and one person's money, in Ops (2 January 2027)

- `feat/ops-transactions`. Start with `packages/contracts/src/ops-transactions.ts` (the shapes), then `operations/ops-transactions.ts` and `operations/ops-money.ts` (the reads).
- **Nothing a supporter wrote is read**, not their name and not their note. A test searches the answers for both.
- **The "can they withdraw" list is the withdrawal's own rules** (`ready-margin.ts` and the quote). A new rule there needs its line here; a test fails until it has one.
- **The payment partner is asked separately** (`…/money/partner`), so TipMe's own figures never wait for it. It only reads: looking at someone's money never corrects their bank.
- The screens are drawn once and dressed by `ops-look.tsx` for the three looks. `ops-money.css` is their one sheet.
- A sent-back withdrawal says only that the bank sent it back: nothing in TipMe records what follows one.
- The board's made-up people are in `tests/e2e/ops-money-samples.ts`. `GIVE_SCREENS=<folder>` takes the photos.

# Handoff: every bank saved in naira (2 January 2027)

- `feat/bank-saved-in-naira`. Start with `inNaira` in `packages/payments/src/bachs/payouts.ts`: everything that adds a bank, looks at one again or sends a withdrawal goes through it.
- **Before a withdrawal, a bank that can't be read never stops it**, and one known to be in another currency is a definite refusal (`BANK_NOT_IN_NAIRA`) with nothing sent. Keep it that way: an unclear error there would leave the withdrawal stuck as unknown.
- `addInNaira` in `register-bank-everywhere.ts` tells staff. All four bank routes answer `PAYOUT_DESTINATION_REFUSED`.
- Checked in the sandbox on 2 January: a bank held in dollars became naira, stayed usable and kept its number.

# Handoff: the money on an older account (1 January 2027)

- `feat/collect-moves-old-money`. Start with ADR-0016's second amendment of 1 January, then `packages/database/src/operations/old-account-money.ts` (the books) and `old-account-sweeps.ts` (what to ask for, and when).
- **The transfer machine is the one that was there.** `collect-transfers.ts` sends `sweep` and `moved` as it sends a share; `finishOldSweep` writes the second leg in the transaction that books the first.
- **`on_old_account` is never withdrawable.** Home, Withdraw and the phone apps read it inside "arriving", so copies of the apps already out need nothing new.
- **Old code can't read the two new kinds.** Every API and worker copy must be on this release before the switch goes on, and the switch must stay on a release that has it.
- A tip paid on the old account after the move is booked there and brings the next look forward (`askOldAccountAt`).
- The pretend bank for the tests is `tests/integration/collect-move-bench.mjs`. Keep its one fixed `database` object: the tracing loader copies exports when a file loads.

# Handoff: the phone apps are coming, on the website (1 January 2027)

- `feat/apps-coming-soon`. The card is `apps/web/src/components/landing/apps-soon.tsx`; the line is in `landing/footer.tsx`, which the website pages share.
- **When an app is in a store:** the card gets its link, and both "Coming soon" tags go. `landing-sections.test.mjs` refuses a store's name or a button until then.
- **Home's stylesheets are 49.8 KB of their 50 KB.** The hidden strip of real people has its own sheet (`styles/people.css`) to make room. When the strip comes back, something else must be trimmed by about 1 KB.
- New pictures must be 600 by 952 and under 60 KB. The card cuts them off at the bottom, and its height follows the screen's width so they never run out.

# Handoff: moving older accounts to You collect (1 January 2027)

- `feat/collect-moves`. Start with ADR-0016's amendment, then `packages/database/src/operations/collect-moves.ts`.
- **Only `moveToCollect` changes a decided recipient's mode**, and only to `collect`. `collection-mode.test.mjs` refuses a write anywhere else.
- **The offer and the acceptance ask the same checks** (`refuseMove`), the second time under the page's lock. They are the account reset's, without its bank-change check.
- The bank form's two routes take `moveId`. Nothing is moved until the code is spent and the names agree; the bank is added after the move has been saved.
- `tellVerified` sends `collect_move_done` in place of `collect_verified`, once.
- The screens' words and choices are in `apps/web/src/lib/collect-move.ts`. The bank form is the one on Withdraw, with `move`.
- **The move happens when the bank is added, before our payment partner has checked it.** So the waiting words say new tips are collected by TipMe already.
- The browser test's last part turns the real switches on, so it runs with `E2E_ALONE=1`.

# Handoff: a new name for a business (1 January 2027)

- `feat/business-names`. Start with ADR-0030, then `packages/database/src/operations/business-name.ts`.
- **Only `approveBusinessName` changes a verified business's name.** It runs inside `business.rename`, so never call it from a route.
- **The bank rule was already there.** `businessBankBlock` answers `name_changed` when a bank was checked against another name; this only tells the owners.
- The email package can't read contracts, so `business_name_decided` has its own words. `packages/database/test/business-name-mail.test.mjs` holds them to the bell's.
- What is left opens as its day starts in Lagos, because the screen says a day (`nextNameChange`).

# Handoff: more for a business to print (1 January 2027)

- `feat/business-prints`. The drawings are in `apps/web/src/lib/redesign-sign.ts`; `printShapes`, `printInks` and `proPrint` say what a business gets, from `business.extras` in the codes answer.
- **Keep a code on whole dots.** Drawn across part of one it gets hairlines and won't scan, so a folding card's sides start on a rounded one. The browser test reads every code back.
- The phone apps read the same answer and ignore `extras`; their own list of shapes is `SheetShape`.

# Handoff: a business's own look for customers (1 January 2027)

- `feat/business-look`. Start with ADR-0029, then `packages/contracts/src/business-look.ts` (the colours, the hours and their words) and `packages/database/src/operations/business-look.ts`.
- **What is kept and what customers see are two reads.** `businessLook` is the owner's, on any plan. `publicLooks` gives nothing unless the business is on Business Pro, verified and not paused; the public routes also pass `extrasOn`.
- **A picture's small copy is always in Postgres**, even with R2 on. The full one moves as logos do (`docs/runbooks/photos.md`).
- The owner's screen is `business-look.tsx`. Its picker is the shared one with `band`, which keeps 12:5. The public band is `place-band.tsx`.
- The browser test turns the real switches on, so it runs with `E2E_ALONE=1`.

# Handoff: an accountant for a business (1 January 2027)

- `feat/business-accountant`. Start with ADR-0028, then `packages/database/src/operations/business-accountants.ts` and `apps/api/src/business/report-links.controller.ts`.
- **Anyone can call `/v1/report-links/…`.** Every refusal about the link itself is the same 404; don't add one that says why. The code always goes to the saved email.
- `accountant_report_ready` and `business_accountant_code` are emails to someone with no account. The "stop" token in the first holds the link's id, not a user's (`business-accountant-mail.ts`), and the sender asks again before it sends.
- The page is `apps/web/src/components/pub/report-link.tsx`, at `/report/{link}`. It is not indexed.
- **A new address the website calls must be listed in `app.factory.ts`**, or the browser can't read its answer. Only a test that uses the real API finds that.

# Handoff: Business Pro's monthly reports (1 January 2027)

- `feat/business-reports`. Start with ADR-0027, then `packages/database/src/operations/business-reports.ts`.
- **Never add naira to a report from the tips themselves.** It may only add up amounts `BusinessWeek` already gives; `packages/database/test/business-report.test.mjs` looks for anything that could be worked out.
- `missing` says which tips an amount leaves out, and every screen, file and email must say so. `shared` means the amount is from before an agreed share: say "after TipMe's fee", never "your staff kept".
- The words the screen and the files share are in `packages/contracts/src/business-reports.ts`. The files are in `apps/api/src/business/report/`.
- `business_pro_extras` is asked through `BusinessProExtrasGuard` (404 when off) and `BusinessDetail.extras`. The parts that come next use the same two.
- The email goes with the monthly job at 07:00 on the 1st, Lagos (`apps/worker/src/handlers/business-reports.ts`). Its switch is on the Reports part, not in Settings: it belongs to a business.

# Handoff: a lock for the website (31 December 2026)

- `feat/website-lock`. Start with ADR-0026, then `packages/database/src/operations/browser-lock.ts` and `apps/web/src/lib/browser-lock.ts`.
- **A new signed-in route is locked by default** (`SessionGuard`, 423 `BROWSER_LOCKED`). `@AllowWhenLocked()` lets a locked browser use it: only the lock's own state, code and open routes, and signing out.
- **Outside the guard ask `resolveSession`**, which answers a locked browser as signed out. Only the guard uses `resolveSessionOrLocked`.
- `isLocked` reads the switch from the database, never `featureOn`, which says "off" when it can't read.
- In the browser every API answer passes `noteLockedAnswer`; `BrowserLock` wraps the dashboard's and the admin's layouts and takes the page away. The page's own clock runs a second behind the server's, never ahead.
- `localStorage['tipme:lock']` holds only when this browser was last known to be open. Without it nothing is asked.

# Handoff: tips from abroad (31 December 2026)

- **Kobo columns never hold cents.** Dollars live in `tip_dollar_charges`, `tip_dollar_payments`, `dollar_exchanges`, and the `dollar_*` columns of `tip_refunds` and `disputes`. On a dollar tip `tips`, `tip_quotes`, `tip_refunds.amount_minor` and `disputes.amount_minor` stay in naira.
- **Dollar postings have their own types** (`dollar_payment`, `dollar_reversal`, `currency_exchange`), so a reader of `payment` or `reversal` sees naira only. Keep it so in any new ledger reader.
- **The exchange** is `runDollarExchange` (`dollar-exchange.ts`), run hourly by the worker (`handlers/dollar-exchange.ts`). It writes a request down before it asks, and an unknown outcome is only ever looked up. `dollar_tips` still can't go on where payments are real (`setFeatureSwitch`, `dollarTipsOpen`): that is the owner's to change, after the sandbox check.
- **Anything new that gives a dollar tip's money back** must ask `dollarExchangeOpen` under the tip's lock and wait, as refunds and lost disputes do.
- A refund after a tip's exchange is paid from TipMe's dollar balance, so a small amount of dollars is kept there.
- The rate is read from the partner when a tip is quoted (`dollar-rate.ts`, `apps/api/src/checkout/dollar-tips.ts`). That call has only been tested against a stand-in: the owner's sandbox check (`docs/runbooks/abroad-sandbox-check.md`) comes first.
- Everything shows only when the server says so: `dollars` on a tip page, `charge` on an intent, a payment page or a receipt, `hasAbroad` in the tip totals. Without them each screen is as it was.
- No price, fee or rate is worked out in the browser. `lib/dollars.ts` only writes and reads dollar amounts.
- A supporter is charged in dollars; a creator sees naira only, and that the tip came from abroad. No screen shows a rate, except Dollar tips in Ops.
- Dollar cards use one box for the number, date and code. The pretend partner's box is `apps/api/src/checkout/mock-payment-script.ts`; compare it with the real one on staging.
- Ops has its own page, `/ops/plan-fees/dollar-tips` (`fees.manage`): card cost, smallest tip and what comes off the rate; two people for each change.
- Page Studio tip pages offer dollars in all 11 styles (`appreciation-form.tsx`, `abroad-studio.spec.ts`).

# Handoff: a lock for the phone apps (31 December 2026)

- `feat/app-lock`. Start with `apps/mobile/src/lock/lock.ts`. Rebuild the native app: `modules/face-pin` has a second module, and its first now takes what it keeps something for.
- An iPhone calls the app inactive while its own Face ID box is up. Only `background` counts as leaving, or a refused look would be asked again for ever.
- The picture for the list of open apps is taken before JavaScript could cover the page: `AppPinModule` does that itself.
- `useWhiteClock` hears of the lock: the page under the cover still says what colour the clock is. On Android a window over the page copies that colour as it opens, so the cover tells its own window afterwards (`appPin.clock`).
- **Android: one `KeyboardProvider`, at the root** (`test/pad-follower.test.mjs`). A second one inside a Modal silences it for good once that closes. A Modal that was typed in closes through `afterPad` (`src/ui/pad-gone.ts`), and a sheet stands on the pad (`PadUnder` in `src/ui/sheet.tsx`).
- The keyboard of a practice phone floats and covers nothing. Try these with one that is fixed to the foot of the screen.

# Earlier handoff: the Android app, and what the apps still lacked (31 December 2026)

- `feat/android-look`. How it is put together: "One set of screens, two looks" and "Android's own look" in `apps/mobile/AGENTS.md`. Large in lines because the iPhone's screens became the shared ones and the old shared ones went.
- Rebuild the native app for it: `modules/home-widgets`, `modules/face-pin` and the new `modules/phone-files` have Android sides.
- The repository's own checks don't run the app's tests: `apps/mobile` is installed apart. Run `pnpm typecheck && pnpm lint && pnpm test` there.
- Checks on 31 December: app types and lint clean; as Android 1,214 tests pass, 17 skipped; as iPhone and iPad all pass; 49 file checks pass. The iPhone run had three failures while the Mac slept; both files passed when run again.
- Tried on a practice phone (Android 16) and, by the owner, on a real one. The fingerprint box of a Samsung on Android 17 has no "Use PIN", so our own page offers it.
- A server older than this branch has no answer for a suggestion or for "Is TipMe easy to use?": the app then shows neither.
- Before `pro_suggestions` goes on anywhere, look at the cards on both phones: they were tested, not yet compared with their drawings.

# Earlier handoff: a business's week by day and its withdrawals, on the website (30 December 2026)

- `feat/business-money-web`. `day-bars.tsx` draws the week, `withdraw-history.tsx` a person's withdrawals and a business's: `whose` picks the words, so a business is never told "your bank" (`test/redesign-withdraw.test.mjs`).
- Shared with the phone app now: `lib/business/use-business-outs.ts` (the reader) and `dayWords`/`dayLine` in `lib/business/week-days.ts`.
- A bar is named by the word under it ("Mon"), not the whole day: the accessibility check asks for it, for people who press by voice.
- A part-sent withdrawal's amount leaves out what came back: the server counts it so (`WithdrawalRow.parts`).

# Earlier handoff: Escape, a business's figures, Face ID, widgets (30 December 2026)

- `feat/sheet-escape`. Two native parts to rebuild for: `modules/face-pin` and `modules/home-widgets` with `plugins/widgets.js`, which adds the widgets' own target to the Xcode project.
- **A simulator's keychain gives the kept PIN without asking for a face.** So the app asks first (`FacePinModule.swift`), and `test/face-pin.test.mjs` holds it to that. Try it on a real iPhone, with a second face added, before the app goes to anyone.
- To have a simulator know a face: `xcrun simctl spawn <id> notifyutil -s com.apple.BiometricKit.enrollmentChanged 1`, then `-p` with the same name; `-p com.apple.BiometricKit_Sim.pearl.match` (or `.nomatch`) answers it.
- A React Native view that draws nothing is merged away, and what it listens for goes with it: `collapsable={false}` (`shell/flow.ios.tsx`).
- `Kept.swift` holds what the widgets say and is copied into their target by the plugin. `node --test test/widgets.test.mjs` runs its cases on a Mac.
- Escape throws away what was typed in a form as its cross does, without asking.
- A business day with too few tips to show is added to the next day that can be.

# Earlier handoff: the app on the iPad (30 December 2026)

- `feat/ipad-look`. How it is put together: "On an iPad" in `apps/mobile/AGENTS.md`. `~/pad/frame.ios.tsx` and `~/pad/two.ios.tsx` are where to start.
- The sidebar is drawn by the app: the phone's own can't hold a place that is in no tab, nor the person's name at its foot.
- Two native parts to rebuild for: `modules/menu-bar` and `plugins/menu-bar.js`, which adds to `AppDelegate.swift` and stops the build if that file has changed shape.
- Checks on 30 December: types and lint clean; 1,013 tests as iPhone and iPad, 338 as Android and 36 file checks pass. Seen in simulators only (iPadOS 26.5 and 27.3): lying down, upright, dark and in small windows.
- Not seen: the card of shortcuts while ⌘ is held and the light under a pointer. The simulator showed that card for no app, Safari included.

# Earlier handoff: the iPhone app, drawn for iPhone (29 December 2026)

- `feat/iphone-look` holds `dev` as it was on 29 December. The app follows the website's newer account rules: closing an account, a new sign-in email, a recovery email and a live webhook each take an emailed code; a business has a daily limit; a paused business says its money waits.
- `apps/mobile/src/swaps/lib/use-typed-early.ts` exists because the website's own reads the page's HTML: without it, sign-in stops the app. Look for `document.` in shared hooks after every merge from `dev`.
- Developers (30 December): each part is a page of the QR tab (`developers/*-pages.ios.tsx`), and whatever is made or changed is one sheet at `dashboard/dev/[what]` (`dev-sheet.ios.tsx`). What is asked, checked and sent is shared with Android in `use-keys`, `use-hook`, `use-app` and `use-app-money`.
- Open, small: with one app's inner page (`?tab=`) under the list of apps, a link from outside the app to that same app shows the inner page. Nothing inside the app does it.
- Checks on 30 December: types and lint clean; tests on iPhone, on Android and the file checks pass. Seen in the simulator only (iPhone 18 Pro, iOS 27.3), against made-up data; never on a real iPhone.

# Earlier handoff: the phone app without its demo (29 December 2026)

- Branch `feat/app-links`. `src/demo` is now `test/made-up`: the server, live stream, store and phone the tests use, put in place by `test/setup.ts`. A test that wants the real store or phone asks for it (`store.ios.test.tsx`, `store.android.test.ts`, `phone-alerts.test.tsx`).
- The app needs `TIPME_API` when it is built; `app.config.ts` stops without it.
- App checks: types and lint clean, 320 tests and 29 file checks pass. Not run: the website's and server's suites, which nothing here touches.

# Earlier handoff: links that open the phone app (28 December 2026)

- Branch `feat/app-links`, stacked on `feat/phone-notifications`. ADR-0021 says how; `docs/runbooks/app-links.md` says what the owner sets and what to try first.
- Website: `apps/web/src/lib/app-links.ts` holds the paths and both answers. App: `app.config.ts` holds Android's list, `+native-intent.tsx` takes the link, `dashboard/[...missing].tsx` stands in for a page this version lacks.
- Never opened from a real link on a phone: there are no developer accounts yet.
- A signed-out person who taps a link comes back to its page after signing in, without what follows a `?`.

# Earlier handoff: notifications on the phone (28 December 2026)

- Branch `feat/phone-notifications`, stacked on `feat/store-pro`. ADR-0020 says how; `docs/runbooks/phone-alerts.md` says what the owner sets up and what to try first.
- Server: `operations/phone-alerts.ts` leaves word inside the event's own transaction and hands rows out; `apps/worker/src/push` talks to Apple and Google; `phone-alerts-loop.ts` runs both. A new event calls `alertPhones` or `alertAccountProblem` beside its bell notice.
- App: `src/alerts/phone.ts` is the only file that asks the phone; `alerts.ts` holds the steps; the tests have a made-up phone.
- Never delivered to a real phone: there are no developer accounts yet. The Privacy page must name this before the switch goes on.

# Earlier handoff: Pro sold in the phone app (28 December 2026)

- Branch `feat/store-pro`, stacked on `feat/mobile-app`. ADR-0019 says how; `docs/runbooks/store-pro.md` says what the owner sets up and what to try first.
- The server asks the stores (`packages/payments/src/stores`, `operations/store-pro.ts`, the worker's `handleStorePro`). The website only says when a store pays. In the app, `src/pro/shop.ts` is the only file that knows `expo-iap`, and `buying.ts` holds the steps.
- Never tried with a real store on either phone: there are no developer accounts yet.
- A new personal-plan state: `current.paidBy` may be `app_store` or `google_play`. Read `MyPro.store` for what the store is doing.

# Earlier handoff: the phone app (28 December 2026)

- Branch `feat/mobile-app` from `dev`; one draft PR into `dev`. Everything is in `apps/mobile` (its own install; read its `AGENTS.md`), with ADR-0018. Outside it: `pnpm-workspace.yaml` leaves the folder out, `.prettierignore` skips the generated native projects, and the docs. The website, API and database are unchanged.
- Not released and not in CI. See ADR-0018 for what the owner must decide first.
- Looked at in the simulators, mostly in the demo: iPhone 18 Pro (iOS 27.3; there also signed in against the clickable copy, with a pretend tip arriving live), iPhone 17 Pro (iOS 26.5), the foldable iPhone closed, an iPad, and an Android 16 phone. In a release build too. Never run on a real phone, and motion can only be judged there.
- The foldable, closed, has its clock and the bottom bar down one side (iOS 27). `Screen` pads for the side edges (`sides`); a page drawn without `Screen` must do the same.
- A page of the bottom bar is told the bar is part of its bottom edge. A sheet covers the bar, so `Sheet` measures the screen itself.
- Not seen: an iPhone older than iOS 26 (no such simulator here; its blur was looked at by forcing it), the foldable opened, a card payment to its end, the robot check, a real printer.
- Known and left: the phone's clock stays white over the lilac tip moment on iOS; no tip sound; after paying in the browser sheet the person closes it by hand; animated covers stand still.

# Current handoff: the release of 29 December 2026

- `release/2026-12-29` holds `dev` up to #686, the account changes below, and the three items here. After it is merged, merge `main` back into `dev`.
- **Refunds and disputes say their currency.** A refund event keeps the currency it names (`provider.ts`), and tips, collect tips and Pro book it only when it is the payment's own. Otherwise an issue opens (`tip_refund_currency.<id>`, or the refund's own `payment_reversed`), what is held stays held, and the tip can't be refunded again while it is open. A dispute in another currency holds the whole share (migration 0194 lets the database keep that; `feat/tips-from-abroad` carries the same change in its own 0192, to drop when it renumbers).
- **The staging release check** pressed "Make my page live" or the switch, and stopped when Settings showed both. `tests/shared/make-live.ts` now takes the first; `release-steps.spec.ts` tries it with both on screen.

# Earlier handoff: emailed codes, staff and business permissions (28 December 2026)

- An emailed code approves one thing (`approves` in `email-sign-in.ts`): one bank, one withdrawal, one closing. The calls that send those codes now take the details in their body.
- `refuseOwnRecord` (`own-record.ts`) and `interested` (`serious-actions.ts`) say which staff may decide; both let someone act when nobody else can.
- The business week's naira is added up at midnight in Lagos (`businessWeek`, `countedTo`); its counts are live.
- Migration 0192 (a withdrawal hold can name an account instead of a page).
- The phone app draft has to send the new code requests and show the new answers.

# Earlier handoff: faint words made readable (29 December 2026)

- `--chip` on purple is 0.1 white, not 0.18: white 14px words on it now keep 4.5:1. `--warn` in light is `#a84c08`. Unit tests in `dashboard-poster-shell-css.test.mjs` and `ops-redesign.test.mjs` measure both.
- Ops tables: a table whose rows don't open can be scrolled with the keyboard, and a row that opens is named by the words it shows. "Hold to…" buttons are named by their visible words, so voice control can press them.
- On a phone a long state in an Ops table takes a second line instead of running off the edge.
- The contrast check skips the footer's sliding wordmark (`.mega`): it is a logo, hidden from screen readers.

# Earlier handoff: gifts on our own payment page, invites, and fewer words (28 December 2026)

- **Before `own_checkout_gifts` goes on:** a real gift on staging; in production only once `own_checkout` is on and settled.
- **Before `tip_invites` goes on:** the Privacy page has to cover invites (the names kept, the one-use email, two cookies). It also needs `public_redesign`.
- **Fewer words** (owner, 28 December): gone are "No account needed. You pay exactly this amount.", the lines under the email and the card boxes on the payment page, "includes processing" beside the fee, and the steps on a tip that has arrived. A tip still on its way, declined or taken back keeps its steps. "Your bank statement will say TipMe", the reference and the refund line stay.
- `tipSteps` answers an empty list for a paid tip, in both looks; the sheet then draws no steps.
- The older tip form keeps its first line: it shows only in test mode.
- The phone app draft has to copy the fee label and the missing steps.

- **The home page's "Real people. Real tips." strip is hidden** (owner, 29 December). It comes back by itself once every card in `lib/landing/creators.ts` is a real person with a name, handle and photo, each with their permission.

# Earlier handoff: what a day of testing found (28 December 2026)

- **Sign-up** keeps where someone is in this tab (`lib/sign-up-place.ts`): the choice, the email and that a code was sent, never the code. A reload goes on from the same step; Back returns to the choice.
- **An account being moved** is said above every dashboard page and in the bell (`components/account/account-move.tsx`), in all three looks, with the way to stop it.
- **Reads give up after 15 seconds** (`session-client.ts`), so a silent server ends in "Try again". Writes never give up on their own: a payment or a withdrawal may still have gone through.
- **With no connection** a tapped link keeps the page and says why (`components/dashboard/offline-links.tsx`).
- A control's accessible name holds the words written on it (Tips cards, Earnings bars, Copy link in Campaigns), so voice control can press it.
- The phone app draft still needs two of these: Home's Business Pro price line, and links into one part of Settings.

# Earlier handoff: My QR holds still while its designs arrive (28 December 2026)

- The names and groups of the QR designs now live in `packages/contracts/src/qr.ts`, so the page can draw every place before the list answers; the API's catalogue reads the same names. A design can be picked only once the list has arrived.
- If the list can't be loaded, the empty places go and the page says so.
- `tests/e2e/qr-holds-still.spec.ts` measures what is under the list, before and after, in all three looks.

# Earlier handoff: a daily withdrawal limit for businesses (28 December 2026)

- `business-daily-limit.ts` holds the rule. The quote is already within it; the request checks it again under the business row's lock and answers `BUSINESS_DAILY_LIMIT` (409).
- `businesses.daily_withdrawal_limit_minor` is null for everyone's limit, or one business's higher one, set only by the serious action `business.daily_limit`.
- Migration 0190. Other branches that carry a 0190 have to renumber theirs and give it a later `when`.
- The phone app draft has to copy the owner's words (`money-state.ts`).

# Earlier handoff: closing the account that owns a Giving organisation (28 December 2026)

- `refuseWhileGivingHoldsMoney` (`giving-withdraw-limits.ts`) runs in `deleteAccount` beside the check on apps. It answers `GIVING_ORG_HAS_MONEY` (409); both Settings screens say what to do (`account-end-words.ts`). Only the owner is stopped: other admins can close.
- Once the owner has closed, `givingReadinessFor` answers `owner_closed`: the page says it isn't taking gifts, a gift can't start, and Ops says why.
- The phone app draft has to copy the new words.

# Earlier handoff: money that is still moving (28 December 2026)

- Branch `fix/money-edges`. `refuseWhileMoneyIsTheirs` is now the one guard for closing an account and for a reset; the phone app shows its general message for the new reasons until it copies the words in `account-end-words.ts`.
- `PAGE_MAY_BE_OPEN_MS` (`expire.ts`) must stay longer than the quote's grace plus `CHECKOUT_MINUTES` (`bachs/provider.ts`).
- `createPayout` is for local tests only, in `test-support`; people withdraw with `requestWithdrawal`.
- Left alone on purpose: extra indexes (building them would stop payments being written) and the old request form (the website still sends it).

# Earlier handoff: watching the servers, and jobs that were missed (28 December 2026)

- Branch `fix/server-watch`. After it is merged, the owner puts the outside check online by hand (`docs/runbooks/uptime-check.md`). Its queue alert starts only once this is in production too.
- `rollback-production.sh` needs the word `true` at the end while live payments are on; without it, it stops and changes nothing (`docs/runbooks/production.md`).
- The steps for restoring production in `docs/runbooks/backup-and-restore.md` have never been rehearsed.
- Left out on purpose: a container health check for the workers (a restart could cut a money job in half) and a server setting for the reserve alert level (limits live in code).

# Earlier handoff: small fixes (28 December 2026)

- Branch `fix/small-fixes`, on top of #663; one PR into `dev`.
- **Chance failures.** Tests of a limit per minute call `clearOfMinuteEnd()` (`tests/integration/helpers.mjs`) just before they count. The live stack's API is started again when another test file took its port. An altered ticket is altered inside its seal, never at its last character. The sign-in check's waits use a clock the test moves.
- **Bank details** (`pay-pieces.tsx`): the Copy button is in a `dd` of its own, because a list's rows may hold only names and values. It looks the same.
- **Switches, on staging only:** `useOwnApprovals` reads which waiting requests the reader may approve (`canApproveOwn`, which the API sends only on a test copy), and the button calls the approve-own route Approvals uses. All three looks of the page have it.
- Still open: the poster admin's green and amber tags are under 4.5 to 1 on light cards. The redesigned admin's are not.

# Earlier handoff: docs that match the product (28 December 2026)

- Branch `docs/refresh-28-dec`. The docs site has to be deployed by hand from `main` after the next release (`docs/runbooks/docs-site.md`); a run already waiting for approval ships the guides as they were when it was queued, so reject it.
- Where the old and the redesigned dashboard name something differently, the guides give both names. Remove the old ones when `dashboard_redesign` is on for everybody.
- When `oauth_apps` or `developer_app_fees` goes on, take the "not open yet" notes off the Connect with TipMe and App fees guides, "What is coming" off the first page, and the matching lines in Limits and Errors.
- ADRs and decisions got dated notes, not new meanings. D-02, D-04, D-06 and D-07 stay OPEN.

# Earlier handoff: an invite link asks first (27 December 2026)

- Branch `feat/invite-link-asks` from `dev`; one PR into `dev`. `/r/<code>` used to save `tipme_ref` as it opened. The redesigned page asks, and saves nothing and reads nothing about the device before Yes (`referral-ask.tsx`). Yes is today's visit (`runReferralVisit`), with the settings already read.
- Asked the same for every code. Not asked when `referrals` is off or the browser already holds a valid cookie (`savedUntil` on `GET /v1/referrals/config`, which never says which code).
- Without JavaScript, Yes is the API's own link, which saves the cookie, and No is the plain way on. If the settings can't be read, it still asks, and Yes goes through that link.
- `POST /v1/referrals/forget` removes the cookie and this device's marks. Its button is on the Privacy page, in "Referral links", because the Cookies page (batch 15) isn't approved yet. Move it there when it is.
- The two older looks of `/r/<code>` still save by themselves, as before: only the redesigned one was drawn. The Privacy page says which of the two is true, by the same switch.

# Earlier handoff: what a refund gives back (27 December 2026)

- Branch `feat/refund-line` from `dev`; one PR into `dev`. A refund has always kept TipMe's fee (`tipRefundParts`); the redesigned pages now say so first.
- TipMe's own payment page, by card, above Pay: `GET /v1/tips/:tipId/payment` sends `refundFeeMinor`, the fee on that tip's quote, left out when it is 0. An app's own fee is never part of it.
- When the partner's own page has to be used, the redesigned page waits to be pressed (`usePayPage({ waits: true })`, `flow.leave()`). Today's page, and a tip with no fee, leave by themselves as before.
- A tip page whose tips aren't paid on TipMe's page has no amount yet, so it says the percent: `refundFeeBps` on the public profile and the staff page, from `tipFeeBpsNow`, which follows the quote's own rules and writes nothing.
- Bank transfer says nothing about refunds: the owner doesn't want a line there.
- Not covered, because it wasn't drawn: a page in a Page Studio style, and a checkout started from another app, when TipMe's own payment page is off.

# Earlier handoff: a closed account's card (27 December 2026)

- Branch `fix/closed-account-card` from `dev`; one PR into `dev`. Closing an account left `pro_auto_renew` on, so the saved card was charged for the next month of Pro. `deleteAccount` now deletes the row, and the renewal sweep skips a closed page, which covers accounts closed before this.
- Business Pro was already safe: a card is charged only while its owner is still an open owner.

# Earlier handoff: deleting old data (27 December 2026)

- Branch `feat/data-deletion` from `dev`; one draft PR into `dev`. Two switches, off everywhere until a lawyer answers: `delete_closed_notes` and `delete_expired_records`. No migration.
- `packages/database/src/operations/record-retention.ts` does the deleting, `packages/domain/src/record-retention.ts` holds the periods, `apps/worker/src/handlers/record-retention.ts` reads the switches on the 01:00 Lagos job. `deleteAccount` takes `deleteNotes`; the API passes the switch.
- The ledger and status history refuse changes, so a payment past its time loses its names and partner references and keeps its amount.

# Earlier handoff: the website's other pages (27 December 2026)

- Branch `feat/site-pages-redesign` from `dev`; one PR into `dev`. `components/site/*`: the frame, menu and footer are Home's own, the pages are new, and every rule in `site.css` sits under `.lp.st`. Each page asks `getPublicRedesignOn()` and draws today's page otherwise.
- `components/marketing/sheets/site.tsx` imports Home's four sheets in Home's order, then its own. Leave one out and the build splits Home's file in two, and Home downloads more than its budget (`test/route-css.test.mjs`).
- What Pro asks and starts, the interest form and where people meet you are today's hooks, shared (`use-meet-people.ts`, `use-interest-draft.ts`).
- The legal pages render the same sections; `site-legal.tsx` only adds the list of them.
- The browser tests' accessibility checks run only with `TIPME_UI_CHECKS=enforce`. Earlier redesign runs set another name and skipped them, so PR descriptions before this one that say axe was on are wrong. Run again with it on, 354 of 362 passed. Five failures were real and are fixed here: a paused organisation's note was white on near-white, an address that can't change was faded below 4.5:1, and a bank transfer's details were not a well-formed list. Three were the test's own: a page's title arrives a moment after a link is followed, and axe can't see what is behind the partner's clear card boxes.

# Earlier handoff: the public giving page and the giver's receipt (27 December 2026)

- Branch `feat/giving-public-redesign` from `dev`; one PR into `dev`. Both pages draw the redesign while `public_redesign` is on, else the poster or today's page, as before. `components/pub/give-page.tsx`, `give-form.tsx`, `gift-receipt.tsx`; styles in `pub-give.css`.
- One form in place of the steps. Its rules are pure and tested in `lib/giving/give-one.ts`, over the steps' own (`give-flow.ts`, `give-api.ts`); starting the gift is shared with today's form (`lib/giving/start-gift.ts`). Which branch stays its own step, because each branch has its own address and purposes.
- The same gift tried again keeps its idempotency key; change anything and it is a new gift (`giftKey`).
- A receipt's own read says nothing about style. The web answers `/api/gift-look/<organisation>` from the cached public giving page, so the API didn't change. Classic is lilac, and so is any failure.
- A style has one mode on a giving page (its own, as today): only Classic follows the phone's light or dark.
- `.pub-two` was defined twice, in the sheet every public page loads (recovery's pair of buttons) and in `pub-lilac.css` (the two columns), so whichever loaded last won. The pair is `.pub-pair` now, in `pub.css` only, and `pub-pages.test.mjs` fails if a class is styled by two public sheets.
- `useEndTyping` came out of the tip form unchanged, and the giving form uses it too.
- The hold and TipMe out of reach can't be brought about for one browser, so they are rendered in `apps/web/test/give-page-render.test.mjs`.

# Earlier handoff: the redesigned Giving, step 8 (27 December 2026)

- Branch `feat/giving-redesign-running`, on top of step 7; PR into `dev`. `giving-reports.tsx`, `giving-log.tsx` and `giving-plan.tsx`; words and rules in `lib/redesign-giving-running.ts`.
- Today's hooks do the reads, with options only the redesign passes: `useGivingReports` takes the day and what a period is, `useGivingAudit({ holds })` stops re-reading the first page once someone reads on, `useGivingPlan({ keep })` keeps a plan already read when reading it again fails.
- Plan reads itself again on focus, on the way back to the part, when the browser restores the page, and before it opens a payment: a month paid for in another tab must not be offered again, and the server would take a second one. If that last read fails, no payment is opened.
- The API says only that a payment is no longer open, not how it ended. Plan compares the last day paid for with the one when the wait began: later means it landed, otherwise "wasn't confirmed".
- `apiDownload` now answers "failed" when the connection goes part way through a file; it used to throw. This reaches every download, with the switch off too.
- "you and one more" and "up to three years" are words, pinned to the domain's limits by a unit test.

# Earlier handoff: the redesigned Giving, step 7 (27 December 2026)

- Branch `feat/giving-redesign-lists`, on top of step 6; PR into `dev`. `giving-cats.tsx`, `giving-branches.tsx`, `giving-codes.tsx` with `giving-codes-print.tsx`, and `giving-people.tsx`; what they share is in `giving-list-parts.tsx`, words and rules in `lib/redesign-giving-lists.ts`.
- Today's hooks do the reads. With `{ keep: true }`, which only the redesign passes, a later read that fails leaves the list on screen, and a first one fails if the branches can't be read (today's pages show none).
- Each part is read again when it is shown again and after each change, so an earlier read still on its way can't put the old list back.
- A sheet is dropped as soon as its part goes out of sight, also when a late answer asks for one: opened there it would show nothing and take every tap.
- The one-time invitation link waits in `GivingPeople` until it is closed, so leaving the part, or an answer that comes after leaving, doesn't lose it. What Copy says is in its sheet, since the page's own line is behind it.
- While paused, purposes and branches can't be changed, but someone can be removed, stopped from withdrawing, or have an invitation cancelled, as the API allows.
- `drawGivingSign` (`lib/redesign-sign.ts`) gives a long branch and purpose three lines. `drawLogo` came out of the place sign, which draws as before.

# Earlier handoff: the redesigned Giving, step 6 (27 December 2026)

- Branch `feat/giving-redesign-details`, on top of step 5; PR into `dev`. `giving-details.tsx` is the list and the pages inside it, `giving-profile.tsx` the picture, words and contact, `giving-look.tsx` the look, `giving-asks.tsx` what people are asked, `giving-route.tsx` how gifts reach them; words are in `lib/redesign-giving-details.ts`.
- Today's hooks still do the reads and saves, except what people are asked: `use-giving-asks.ts` sends each switch on its own and the amounts on theirs, one request at a time (`useInTurn`), because each answer is the whole organisation and an older one arriving last would put old values back.
- Shared with today's pages: what is being typed in Profile stays when another save brings a newer organisation (`lib/keep-typed.ts`), and the partner account's buttons are ready again when Back restores the page.
- How gifts reach them is drawn afresh each time the address asks for `#route` (`asks` in `giving-details.tsx`), so a notice shows how it stands now. Its sheet closes when Details goes out of sight: one opened behind another page takes every tap.
- The preview draws the real giving page at a phone's width and shrinks it (`zoom`), so names wrap as people see them. It reads the purposes and branches again each time it is shown.
- The API can't remove a logo or cover, nor hold a second cover position for phones, so neither drawn control is there.

# Earlier handoff: the redesigned Giving, step 5 (27 December 2026)

- Branch `feat/giving-redesign-start`, on top of step 4; PR into `dev`, not merged. `giving-register.tsx` is Add your organisation, `giving-details.tsx` is Details with the page inside it, `giving-check.tsx` is sending the details; words and rules are in `lib/redesign-giving-start.ts`.
- `useGivingRegister`, `useOwnerVerification` and `useVerificationForm` still do every read, file check, save and send. Additions, all shared with today's page:
  - `onSave` and `upload` answer whether they worked, and saving clears an old "couldn't read it again".
  - When the answer to a send never comes, or TipMe says it is closed, the form reads again before it calls the send a failure (`alreadySent`).
  - A failed second read keeps what was already on screen.
  - `useGivingPage` has `refresh`, and ignores an answer for an organisation that is no longer open.
- `#verification` is a page inside the Details part (`givingInside`), so today's mails and notices still lead to it. Once opened it stays in the page, so what was typed is kept. While TipMe is checking it is read again on a live notice, on coming back to it and when the window is looked at again.
- Send can always be pressed: what is missing is marked beside its own field or paper, by the same rule the API has (`whatIsMissing`).

# Earlier handoff: the redesigned Giving, step 4 (27 December 2026)

- Branch `feat/giving-redesign-money`, on top of step 3; PR into `dev`, not merged. `giving-money.tsx` is the page, `giving-withdraw.tsx` the withdrawal, `giving-bank.tsx` the bank form; words and checks said while typing are in `lib/redesign-giving-money.ts`.
- `useGivingSettlement`, `useWithdrawSheet` and `useSettlementBank` still do every read, check and request. Two additions, neither used by today's page: `mayWithdrawKnown` (an HQ admin's answer has come) and `unsure` (a withdrawal's answer never came).
- `#bank` opens the bank form when there is no bank yet; closing it leaves `#money`. The notice above the parts doesn't ask for the bank on Money, which asks itself.
- A withdrawal whose answer never came keeps its key and amount (`askingRef` in `giving-money.tsx`) after the sheet closes: the same amount again is the same request, until the list has it. A page reload loses it, as today.
- "Your bank is being set up" doesn't hide Withdraw: another of the organisation's accounts may be ready, and the quote decides.
- Parts stay in the page behind one another, so `giving.tsx` closes any sheet left open in a part that goes out of sight; an open one would hold the whole page.
- The API doesn't say which bank an earlier withdrawal went to, nor when what is on its way was sent, so neither is shown.

# Earlier handoff: the redesigned Giving, step 3 (27 December 2026)

- Branch `feat/giving-redesign-gifts`, on top of step 2; PR into `dev`, not merged. `giving-gifts.tsx` is the list, `giving-gift.tsx` one gift over it, `giving-receipt.tsx` the receipt on today's paper (`GiftReceiptPaper`); words, days, filters and steps are in `lib/redesign-giving-gifts.ts`.
- `use-address-sheet.ts` keeps an open sheet in the address, so Back closes it. One tip (`use-open-tip.ts`) and one gift share it. It closes only while the address still names that sheet: a page left by a link closes its sheet late.
- "Not paid out yet" is as much as the API can say: some organisations' gifts wait in their own account until they withdraw, and the answer doesn't say whose. Nor does it say when a refund was made.
- Which checks ran is in the pull request.

# Current handoff: the redesigned Giving, step 2 (27 December 2026)

- Branch `feat/giving-redesign-given`, on top of step 1; PR into `dev`, not merged. `giving-given.tsx` draws it; dates, bars and words are in `lib/redesign-giving-given.ts`. The same `GET .../overview` as today's page, read afresh for each set of days so one period's total is never under another's words; today's `useGivingOverview` is untouched.
- With amounts hidden, bars and meters are flat, so their lengths tell nothing either.
- Paid out, the newest gifts and the quick links are no longer in Given, as drawn: they are in Money, Gifts and the menu.
- Which checks ran is in the pull request.

# Current handoff: the redesigned Giving, step 1 (27 December 2026)

- Branch `feat/giving-redesign-home`; PR into `dev`, not merged. `components/dashboard-redesign/giving*.ts(x)`, one stylesheet, and the words and rules in `lib/redesign-giving.ts`. With `dashboard_redesign` off, `/dashboard/giving` is today's.
- A part stays in the page once opened (`hidden`), so typed work and a one-time invitation link survive looking at another part. The address says the organisation (`?org=`) and the part (`#`), and the screen follows both; `useGivingPage().follow` is only for this design.
- Which checks ran is in the pull request.

# Current handoff: the email maker, part 1 (25 December 2026)

- Branch `feat/email-maker`; PR into `dev`, not merged, not deployed, nothing sent. Changed: `packages/contracts` (`announcements.ts`, `updateEmails`), `packages/mail` (`types/announcement-text.ts`, `types/announcement.ts`, both layouts), migration 0187, `operations/announcements.ts`, the preview route, the Announcements screen (`ops-announcement-words.ts`, `announcement-parts.tsx`), the Settings switch, two pictures in `apps/web/public/email/`, runbook `admin-roles.md`.
- A separate review found nine problems, none in the approved Christmas text; all fixed with tests first (name left out cleanly for someone with no page, typed step numbers kept, near-miss marks refused, plain letters safe during a deploy, an older open page keeps a draft's design).
- Every email that existed before is unchanged: 884 renders compared in both looks, none different.
- NOT run here: the full integration and e2e suites (CI); a real inbox (Gmail recolours dark mode its own way, so look at the test on a phone).
- Before sending, each needing the owner's yes: merge and release, all workers on the new version, Announcements set up in production with `news@usetipme.xyz`, the live Free fee is 5%, a test looked at on a phone, a second person's approval.
- Known, already on `dev`: on the Announcements screen a live refresh moves the open draft's revision while keeping unsaved words, so a save can overwrite a colleague's edit.

# Current handoff: the redesigned dashboard, batch 4 (24 December 2026)

- Branches and order: `ACTIVE_TASK.md`. Not merged. Everything new is in `apps/web/src/components/dashboard-redesign/`, one stylesheet per screen (each rule under `.dr`, linked once in `app/dashboard/layout.tsx`), with the words and rules in `lib/redesign-*.ts`. Which screens are rebuilt is `REBUILT` in `lib/dashboard-redesign.ts`; with the switch off or unreadable, today's screens open unchanged.
- Today's logic is shared, not copied: `useBusinessMoney()`, the invite and details hooks, `useProPlan()`, and `developer-api.ts` serve both designs. Change a rule there, once.
- The PIN is asked for on business and app withdrawals only while `withdrawal_pin` is on.
- What the server has no data for is left out and listed in each pull request, not made up.
- Which checks ran is in each pull request. NOT run: a real payment or withdrawal, real phones, Safari, a screen reader.

# Earlier: Business Free's limits after Business Pro (24 December 2026)

- Branch `feat/business-free-limits`; not pushed or merged. Rules: `freeLimitSeats` and `freeChoiceChange` (`packages/domain/src/business-plan.ts`). Reads, the choice and the sweep: `packages/database/src/operations/business-free-limits.ts`. Who is paused is worked out each time, never stored; only the start date, the choice and who was told are.
- Callers pass `freeLimitsOn`; left out, nothing changes. Leaving, removing and closing a location now take the business's lock first, whatever the switch.
- NOT run: the full suites (CI), e2e, a browser, a real payment.

# Earlier: the withdrawal PIN on business and app withdrawals (24 December 2026)

- Branch `feat/pin-business-and-apps`; not pushed or merged. `checkWithdrawalPin` and `assertWithdrawalPin` take a page or a user (`PinHolder`), so an owner with no page is covered. Giving is unchanged.
- Passed: the PIN, business payouts, Pro balance, Giving withdrawals, app fee, apps API and PIN API integration files, contracts and web unit tests, types, lint. NOT run: the full suites (CI), e2e, a real withdrawal.

# Earlier: Design my page, redesigned (24 December 2026)

- Branch `feat/dashboard-redesign-studio`, on top of the redesigned Settings; not merged. `components/dashboard-redesign/studio*.tsx` draw it, `dashboard-redesign-studio.css` styles it, `lib/redesign-studio.ts` holds the words and groups.
- The draft, saving, the check, Publish, Discard and undo are still `useStudioEditor()`, and the preview, block forms and cover picker are today's own. `publish()` and `discard()` now answer whether they worked, and `onShowCover` lets a check's fix open the Cover part. Saving a block's photo moved to `app/dashboard/studio/save-photo.ts`.
- TipMe's own covers wait for Publish (`feat/studio-cover-draft`): `PUT /v1/me/studio/cover-design` keeps one in `studio_draft_covers` as `action = 'design'` (migration 0182), and publishing puts it on the profile and removes the photo. `PUT /v1/me/cover-design` still saves at once for today's editors, Settings and older pages, and forgets a waiting one. The API must be out before or with the web.
- Differences from the board: positioning a photo opens in place, not in a sheet; a saved photo can't be moved, only replaced; blocks move with buttons, not by dragging.
- Which checks ran is in the pull request. NOT run: the full e2e suite (CI), real phones, Safari, a screen reader.

# Earlier: the redesigned Settings (24 December 2026)

- Branch `feat/dashboard-redesign-settings`, on top of the redesigned Pro page; not merged. `components/dashboard-redesign/settings*.tsx` draw the eight parts, `dashboard-redesign-settings.css` styles them, `lib/redesign-settings.ts` holds the parts, the old links that open them and the words.
- Today's Settings logic moved out of its cards into hooks both designs use: `settings/sections/use-{my-page,thanks,security,connected-apps}.ts`, `useCloseAccount` (`data.tsx`), `useSavedPrefs` (`notifications.tsx`) and `lib/save-links.ts`. The requests and rules are the same; change them there, once.
- The bank part is today's own cards (`CollectBankCard`, `DirectGetPaidSteps`), only styled. No money logic changed.
- A login with no page (only a business) keeps today's Settings.
- Not carried over: "Show tips again" and the heart cursor, which do nothing in the redesigned frame. The cover row shows only while Design my page is off.
- Which checks ran is in the pull request. NOT run: the full e2e suite (CI), real phones, Safari, a screen reader.

# Earlier: the redesigned Pro page (24 December 2026)

- Branch `feat/dashboard-redesign-pro`, on top of the redesigned Print; not merged. New in `components/dashboard-redesign/`: `pro.tsx`, `pro-pay.tsx` (the pay sheet and its PIN step), `pro-notices.tsx` (what is happening with a payment, for Settings too), `dashboard-redesign-pro.css`; words and sums in `lib/redesign-pro.ts`. Every read and payment is still `useProPlan()` (`settings/sections/plan.tsx`), so there is one way to pay.
- `POST /v1/me/pro/purchases` takes `pin` with `method: 'balance'`. Today's Settings has no field for it: with `withdrawal_pin` on it says "Enter your withdrawal PIN" and card payment still works. The admin already refuses the PIN switch before `dashboard_redesign`.
- After a checkout the person still returns to Settings, Plan, until the redesigned Settings is in.
- "See Pro" on the rebuilt screens opens `/dashboard/pro`.
- Which checks ran is in the pull request. NOT run: the full e2e suite (CI), a real payment, real phones, Safari, a screen reader.

# Current handoff: the redesigned Print (24 December 2026)

- Branch `feat/dashboard-redesign-print`, on top of the redesigned One campaign; not merged. It ends batch 2. New in `components/dashboard-redesign/`: `print.tsx`, `dashboard-redesign-print.css`. The words of a Pro design's shapes are still `qr/formats/formats.tsx`.
- A sheet is measured in its own width, so the preview and the paper are one drawing at two sizes. On paper only `.dr-paper` is shown.
- Batch 3 (Settings, Design my page, Pro page) is drawn on the board and waits for the owner. Nothing of it is built.
- Which checks ran is in the pull request. NOT run: the full e2e suite (CI), a real printer, real phones, Safari, a screen reader.

# Current handoff: One campaign, redesigned (24 December 2026)

- Branch `feat/dashboard-redesign-campaign`, on top of the redesigned My QR; not merged. New in `components/dashboard-redesign/`: `campaign.tsx`, `campaign-own-page.tsx`, `campaign-code.tsx`, `dashboard-redesign-campaign.css`.
- Today's reads and saves moved as they were into `campaigns/[id]/use-campaign.ts` and `use-campaign-page.ts`; both looks call them.
- Differences from the board: Change opens today's covers and "How it plays" in place (their own design is in batch 3, not approved); a week with 1 or 2 tips is left flat and says why. Renaming goes away once a campaign is stopped, as drawn; today it stays.
- Which checks ran is in the pull request. NOT run: the full e2e suite (CI), real phones, Safari, a screen reader.

# Current handoff: the redesigned My QR (24 December 2026)

- Branch `feat/dashboard-redesign-qr`, on top of the redesigned Campaigns; not merged. New in `components/dashboard-redesign/`: `qr.tsx`, `qr-options.tsx`, `qr-card.tsx` (the square card, and the heart while a design draws), `qr-show.tsx` (saving, sharing, copying and full screen, for One campaign too), `qr-picture.ts` (the 1600 square picture), `dashboard-redesign-qr.css`; words in `lib/redesign-qr.ts`.
- `useQr()` gained options today's screens don't pass: `start` (a campaign's ending, from `?c=`), `only`, and trying the list or a design again. While a campaign is being found no code is shown, so the page's own is never saved by mistake.
- Differences from the board: the saved picture of a Pro design is the square card; the website button shows only while Developers is open; a picked code colour stays when another design is chosen.
- Which checks ran is in the pull request. NOT run: the full e2e suite (CI), real phones, Safari, a screen reader.

# Current handoff: the redesigned Campaigns (24 December 2026)

- Branch `feat/dashboard-redesign-campaigns`, on top of the week and month; not merged. New in `components/dashboard-redesign/`: `campaigns.tsx`, `new-campaign-sheet.tsx`, `toast.tsx` (the short line at the bottom, for other screens too), `dashboard-redesign-campaigns.css`; words in `lib/redesign-campaigns.ts`. The reads are `useCampaigns()` and `useCreateCampaign()`, unchanged.
- QR on a row opens the campaign's own page, as today, until My QR is rebuilt and can open on a campaign.
- Which checks ran is in the pull request. NOT run: the full e2e suite (CI), real phones, Safari, a screen reader.

# Current handoff: the redesigned week and month (24 December 2026)

- Branch `feat/dashboard-redesign-lookback`, on top of the redesigned Earnings; not merged. New in `components/dashboard-redesign/`: `week.tsx`, `month.tsx`, `look-back-parts.tsx`, `thank-you-card.tsx` (the count and the notes), `thank-you-picture.ts` (the 1080 square), `heart.tsx` (the four faces, for other screens too), `dashboard-redesign-lookback.css`; words in `lib/redesign-lookback.ts`.
- `lib/share-card-image.ts` now says what happened (`shared`, `closed`, `saved`, `failed`); today's screens ignore the answer.
- The days come from the tips themselves and are shown only when they add up to the report's total.
- Differences from the board: the week keeps its milestones; its change is a percentage only; the puzzled heart can't be tapped; up to 10 notes are read.
- Which checks ran is in the pull request. NOT run: the full e2e suite (CI), real phones, Safari, a screen reader.

# Current handoff: the redesigned Earnings (24 December 2026)

- Branch `feat/dashboard-redesign-earnings`, on top of the tip moment (#586); not merged. New in `components/dashboard-redesign/`: `earnings.tsx`, `earnings-period.tsx`, `chart.tsx`, `look-back.tsx` (the week and month rows, shared with Home), `dashboard-redesign-earnings.css`; words in `lib/redesign-earnings.ts`. Every read is today's `use-earnings.ts`.
- An answer for another range or period never shows under the one chosen: while it is read there are placeholders, and a failure says so with Try again.
- Differences from the board: Free keeps "Where tips came from", which it has today, so the Pro card no longer lists it as a Pro extra; the average for one week, month or year is after TipMe's fee, and says so; money kept without a bank, or held for a refund, has its own notice; best day is not repeated among the facts.
- Which checks ran is in the pull request. NOT run: the full e2e suite (CI), real phones, a screen reader.

# Current handoff: a tip arriving in the redesigned dashboard (24 December 2026)

- Branch `feat/dashboard-redesign-moment`, on top of the redesigned Home; not merged. `lib/tip-arrival.ts` holds the rules, `components/dashboard-redesign/tip-arrivals.tsx` applies them on every rebuilt screen, `tip-moment.tsx` draws the moment and the line. The bell keeps its other news and the one tip sound (background tab only), and leaves tips to this (`tipsTold`).
- What a browser has told the person is kept in `localStorage` (`tm-tips-seen`: the username, tip ids and a time; no names or amounts). A new browser announces nothing old. It is per browser: another phone tells the same tips again.
- With "hide details" on, the amount is hidden too. The line goes inside an open sheet, since everything outside a modal is out of reach.
- Passed: web unit tests, types, lint, `dashboard-redesign-moment.spec.ts` on lane 6, pictures at 320, 390, 768 and 1280. NOT run: the full e2e suite (CI), real phones, a screen reader.
- On a screen not rebuilt yet, today's toast still says a tip came; the next redesigned Home may then tell it again as "while you were away". It ends when every screen is rebuilt.
- Differences from the board: "3 people" is said only when three different names prove it, else "3 tips"; more tips than one read lists (20) show no total.

# Current handoff: the redesigned Home (24 December 2026)

- Branch `feat/dashboard-redesign-home`, on top of the redesigned Withdraw; not merged. New in `components/dashboard-redesign/`: `home.tsx`, `home-top.tsx`, `home-lower.tsx`, `home-words.tsx`, `dashboard-redesign-home.css`; rules in `lib/redesign-home.ts`. `RedesignWithdraw` takes `sheet`: the same steps over Home, or one withdrawal ("See why"). `useStudioOn` and `useBusinessOffer` moved out of the poster's files, unchanged.
- Home reads its balance, activity and quote again when that sheet closes; the live signal alone could leave the old balance up for ten seconds.
- Passed: web unit tests, types, lint, `dashboard-redesign-home.spec.ts` and `dashboard-redesign-withdraw.spec.ts` on lane 6. Pictures at 320, 390, 768 and 1280 in the three looks were compared with the approved board. NOT run: the full e2e suite (CI), real phones, a screen reader.
- Differences from the board: one notice at a time, the others are rows under "For your account"; an offline page is never asked to share its link; the setup list also shows payments, going live and reset steps when they apply.

# Current handoff: the redesigned Withdraw and the withdrawal PIN screens (24 December 2026)

- Branch `feat/dashboard-redesign-withdraw`, on top of the redesigned Tips (#582) with the PIN server (#583) merged in; not merged into `dev`. New in `components/dashboard-redesign/`: `withdraw.tsx`, `withdraw-amount.tsx`, `withdraw-confirm.tsx`, `withdraw-pin.tsx`, `withdraw-history.tsx`, `use-withdrawal-pin.ts`, `dashboard-redesign-withdraw.css`; rules in `lib/redesign-withdraw.ts`. The balance, limits, fee and the withdrawal request are today's own (`useWithdraw()`); only a screen that asks for the PIN sends one.
- Switch order (owner, 24 Dec 2026): `withdrawal_pin` goes on only while `dashboard_redesign` is on, which can't go off while the PIN is on. `needs` in the catalogue, `assertFeatureSwitchOrder`; 409 `SWITCH_NEEDS_ANOTHER_ON` / `SWITCH_NEEDED_BY_ANOTHER`, before an approval is asked and again under a lock.
- A PIN save with no answer, or a used code, is looked up before it is called failed: saving twice would start the 24-hour wait.
- Differences from the board: with the PIN off the last step is "Check and confirm"; the fee note stays; history shows the amount sent, and what left the balance only for the one just made; "Forgot PIN" explains the wait first; an account paid straight to its bank adds the bank in Settings.
- Which checks ran is in the pull request. NOT run: a real payout, a real phone, a screen reader.

# Current handoff: the redesigned Tips and One tip (24 December 2026)

- Branch `feat/dashboard-redesign-tips`, on top of `feat/dashboard-redesign-frame` (#581); not merged. New in `components/dashboard-redesign/`: `tips.tsx`, `tip-row.tsx`, `tip-sheet.tsx`, `use-open-tip.ts`, `parts.tsx`, `dashboard-redesign-tips.css`; pure helpers in `lib/redesign-tips.ts`. `/dashboard/tips` and `/dashboard/tips/<id>` are on the rebuilt list.
- A tip opens as a sheet at its own address, so Back closes it. With the switch off both pages are exactly as before.
- Passed: web unit tests for the new helpers and styles, types, lint, and `dashboard-redesign-tips.spec.ts` on lane 7. Pictures at 320, 390, 768 and 1280 in the three looks were compared with the approved board. NOT run: the full e2e suite (CI), real phones, a screen reader.
- Differences from the board: the new-tips button names no number; a refunded tip is said only inside the tip; test mode's small print and the "fee covered by TipMe" line are kept.
- Next: Withdraw with the PIN, then Home.

# Current handoff: the redesigned dashboard's switch and frame (24 December 2026)

- Branch `feat/dashboard-redesign-frame`. New: the `dashboard_redesign` switch (contracts, `/health/release`, runbook), `apps/web/src/lib/dashboard-redesign.ts` (which screens are rebuilt; empty so far), `dashboard-redesign-api.ts`, `components/dashboard-redesign/` (frame, More sheet, looks, stylesheet). `dashboard-shell.tsx` picks the new frame only on a rebuilt screen; today's shell and the poster frame are untouched.
- The bell and the sheets are the shared components, dressed by `.dr` rules. No migration.
- Next: Tips and One tip on this branch, then Withdraw. The admin must also refuse the PIN and redesign switches in the wrong order once both exist.

# Current handoff: the withdrawal PIN, server only (24 December 2026)

- Branch `feat/withdrawal-pin-server`; not merged, not deployed. New: `packages/database/src/operations/withdrawal-pin.ts`, `apps/api/src/dashboard/withdrawal-pin.controller.ts`, `packages/contracts/src/withdrawal-pin.ts`, three emails, table `withdrawal_pins`, seven `WITHDRAWAL_PIN_*` error codes. Test results are in the PR.
- For the web: read `GET /v1/me/withdrawal-pin`; send `pin` with the withdrawal while `required`. If saving a PIN gets no answer or `CODE_INVALID`, read the state again before asking for another code: a second save counts as a replacement and starts the 24 hours.
- NOT run: the full integration and e2e suites (CI). No screen exists, so nothing was looked at in a browser.

# Current handoff: measuring paid tips and sharing (22 December 2026)

- Server part, branch `feat/measurement`; not merged, not deployed. `payment_attempts.method`, `tip_measures` (90 days, then `paid_tips_by_*` totals), staff pages out of totals (`?staff=include`), privacy sections "When you tip" and "When you share your page", Ops Visibility line.
- Web part, branch `feat/measurement-web` (on top of the server part), built, not merged or deployed: the tip form sends how the amount was picked and the visit channel; owners' link shares and copies, QR downloads and prints name the page; a tip refused with 400 `VALIDATION_FAILED` while carrying `measure` is sent once more without it, with the same key.
- Passed: affected unit and integration files per task, and the privacy and Ops web tests. NOT run: the full integration and e2e suites (CI).
- Next: a pull request for each branch into `dev`, green CI, then the owner's yes before any merge or deployment. Both may ship in one release; server and privacy page first is preferred. A production rollback moves the API and website together, and the resend covers open pages. The privacy wording about "which page" holds fully only once the web part is out. To ask the owner: words for report and moment shares, which carry no page name, so staff's own still count.

# Current handoff: homepage redesign (`HomepageV2`) and flat buttons (9 December 2026)

- Branch `feat/design-rework`. Changed: `app/page.tsx`, new `components/home/` (`hero-cards`, `how-tabs`, `offscreen-pause`, `sections`) and `app/home.css`; `home-claim.tsx` (field drops what the handle rule refuses as they type; `sanitizeHandleInput` in `lib/claim-check.ts`), `brand.tsx` (the straight arrow slides in a button); `globals.css` and `dashboard/dashboard.css` (old home rules out, button overrides now set `--btn-*` variables, both copies kept identical for `route-css.test.mjs`); `packages/ui` (`tokens.css`, `components.css`, `components.tsx`: new variants, `size`, busy and disabled links take no click); `packages/domain` (`utee` reserved); the board copied to `docs/design/redesign/boards/HomepageV2.dc.html`; docs: DECISION-LOG, `redesign/README.md`, `COMPONENT-STANDARDS.md`, `EXPERIENCE-AND-MOTION.md`, `TYPOGRAPHY.md`.
- Tests: new `packages/ui/test/buttons.test.mjs`; `claim-check` (sanitize), `example-handles`, `plan-fee-copy` and `crisp-text` updated; e2e `home.spec.ts` rewritten, `home-claim.spec.ts` (the nudge is gone, a cleaning test added), review screen "Cards dragged".
- Passed: web typecheck; eslint on the changed web files; the production build (`turbo run build --filter=@tipme/web`); unit suites (ui 48, domain 215, web 1457 with 3 skips, and `route-css.test.mjs` 11 of 11 on the fresh build, so the home's stylesheets are within 32 KB gzip); in a real browser against the dev server (Chromium, desktop 1440 and 390): drag, front, spring, reset, pills, Tip with no request, tabs and arrows, username cleaning, marquee pause, 44px targets, reduced motion, button hover, press, disabled, busy and no sticky hover on touch; axe WCAG 2.2 AA with no violations at 1440, 390 and with motion on.
- NOT run: the e2e suite (it needs the lane stack and its test database); `pnpm perf:lab` (the hero text now fades in, so the LCP budget of 2000 ms needs a check, `/` was ~1000 ms); Linux visual baselines (profile pages' Tip button is flat now; CI artifacts only); the dashboard and `/ops` screens were not looked at after the button change.
- Open for the owner (all marked `PLACEHOLDER` in the code): utee's photo; the business mock's data (Lekki branch, ₦184,000, 42 tips · 11 notes, Chioma, Musa, Efe); "Tips reach the staff on shift"; the "If you're tipping" steps (they dropped the payment-partner line and promise a note back); whether to add a true DM Serif Display italic; the header's nav labels (the design says Pricing and For businesses, the header was left as it is); `/#our-promise` in the footer still has no target (it had none before).
- Buttons that look different now: the header, the phone menu's pinned action, sign-in and welcome cards, every dashboard primary key (still black), "Finish setting up", the Tip button on public pages, quiet (ghost) buttons lose their underline. Controls left raised on purpose: the amount keys (`.tm-choice`, `.withdraw__key`), the lever's thumb, surfaces, the Pro badge and the Studio styles.
- For individuals (second commit): `app/for-creators/page.tsx`, `creators.css`, the shared `app/marketing-v2.css` (moved from `home.css`, classes renamed `v2-*`), `components/marketing/v2-icons.tsx`, the demo off `Surface`; old creators/demo CSS out of `globals.css`, `ops.css` and `dashboard.css`. Checked on a production build (`next start` on :3100): the switch, the example Tip, the claim links, flat buttons, no overflow, axe clean at 1440 and 390 with motion on and off; home rechecked. The running dev server served a stale `globals.css` (old creators rules); restart it to see the page as built.
- For businesses (third commit): `app/for-businesses/page.tsx`, `business.css`, restyled `create-business.tsx` and `business-interest-form.tsx` (words unchanged), `components/business-marketing/` (`customer-demo`, `share-demo`, `on-today-demo`, `v2-tabs`). Checked on a production build with the local API (mock provider, business switches on): the phone flow, tabs and arrows, share options and sentence, On today switches, one Create link to `/sign-up?for=business`, no money or approval words, the hero centred, axe clean at 1440 and 390 with motion on and off, nothing running under reduced motion. Placeholders: Ada's Kitchen, Lekki, the people, the week's counts, the sample note. The coming-soon state was not looked at in a browser.
- Business sign-up (later commit): new `app/sign-up/business-stage.tsx` + `business-signup.css` (kicker, serif title, three promises, a live sketch of the page that follows name, address and location; the card with progress and dressed fields; sketch hidden below 64rem). `business-steps.tsx` gains `onDraft`. Checked in Chrome against the local API (businessSignup on, mock inbox): all four steps at 1440 and 390, refusal state. Typecheck, eslint, prettier clean; `sign-up-path`, `business-setup-form`, `route-css` unit tests pass. NOT run: axe, e2e, reduced-motion check, visual baselines. Seen, not changed: the "Your name" refusal reads "Enter a name, up to 80 characters".
- Pro (later commit): `app/pro/page.tsx`, `pro.css`, `components/marketing/pro-switch-demo.tsx`; `ProOffer` untouched. Checked on the dev server (the API's allowed origin): the pro-buy and pro-page test assertions (price region, Coming only on unbuilt items, 9 Free items, no Get Pro while buying is off, the phone foot key), the switch both ways, the FAQ, no overflow, axe clean at 1440 and 390. The buying-on states were not looked at in a browser.
- Business sign-up (later commit): the in-progress `V2AuthStage` work was committed as found (`wip:` commit), then `app/sign-up/business-stage.tsx` and `business-stage.css` (live preview panel), `business-steps.tsx` (logo tile, richer draft), `sign-up-flow.tsx` (step passed to the stage, email heading). Checked on the local stack by walking the flow with the pretend inbox (stopped before Send to TipMe): every step at 1440 and 390, no overflow, axe clean, sign-in unchanged. Not run: `business-signup.spec.ts` (e2e).

# Current handoff: money in Inter and Inter as the backup letters (17 November 2026)

- Branch `fix/inter-fallback-money`; PR into `dev`, not merged. Changed: `components/money.tsx` (new), ~45 web files (amounts through `<Money>` or the `money` class), `app/layout.tsx` (two next/font faces from `src/fonts/Inter-400-700.woff2`, inline `--font-manrope`/`--font-dm-serif` stacks via `lib/font-stack.ts`), `studio-theme.ts` stacks, `packages/ui` (`--font-money`, `.money`, `--text-tertiary` #6e6a63), mail layout amounts, DECISION-LOG, third-party register.
- Passed (lane 6): web unit tests incl. `money-font.test.mjs` and `route-css.test.mjs` (home CSS 27.4 KB gzip, was 27.2), mail and ui tests, typecheck, lint, format; e2e `nigerian-letters` (burn-in 5x) and the affected specs (failures seen only as timeouts while the machine load average was 50 to 800; each rerun serially passed).
- Left: Linux visual baselines from the CI artifact; amounts inside sentences built as strings (notices, chart tooltips) keep the interface face with ₦ from Inter.

# Current handoff: the last tinted Notices (16 November 2026)

- Branch `refactor/notice-to-design-law`; PR into `dev`, not merged. Changed: 55 web files (Notice → Slip / StandingWarning / LoadFailed), `load-failed.tsx` (`dense`), `packages/ui` (Notice and its CSS removed), CSS selectors that named `.tm-notice`, guard tests (`states-migration.test.mjs`, `packages/ui/test/states.test.mjs`), `ops-staff.spec.ts` (the "✓ " prefix is gone), DECISION-LOG.
- Left: the board's proposed stamps; Try again on reads whose state never clears (Providers, Email, Issues, Usernames).

# Current handoff: Studio Tip bar and the sample announcement (16 November 2026)

- Branch `feat/studio-sticky-tip-bar`; PR into `dev`, not merged. Changed: `components/studio/studio-page.tsx` (rail class), `components/studio/studio.css` (rail placement), `packages/mail` announcement sample and account-events copy (+ `test/fixtures/text-before-m2.json`), new e2e test in `tests/e2e/studio-page.spec.ts`, darwin Studio visual baselines, DECISION-LOG.
- Passed (lane 7, throwaway containers `tipme-tipbar-*`, removed after): web unit tests (incl. `route-css.test.mjs`), mail and contracts tests, root script tests, typecheck, lint; e2e `studio-page` (burn-in 5x), `studio-examples`, `studio-examples.visual` (darwin), `studio-lab`, `profile-page`.
- Left: the six Linux Studio baselines must come from CI's run of this PR (inspect, then commit).

# Current handoff: admin money screens (16 November 2026)

- Branch `feat/ops-pro-refunds-reverse`; PR into `dev`, not merged. New: `components/ops/pro-payments.tsx`, `components/ops/tip-reverse.tsx`, `lib/pro-payment-view.ts`, `lib/tip-reverse-view.ts`; switches screen shows "Not built yet". Contracts: `OpsProPayments`, `OpsProPayment.period`, `OpsFeatureSwitch.notBuilt`, `featureSwitchBuilt`, error `SWITCH_NOT_BUILT`. Runbook `settings-and-switches.md` and DECISION-LOG (2026-11-16) updated.
- Passed (lane 6, throwaway containers `tipme-refrev-*`, removed after): web/contracts/api unit tests, typecheck, lint, `route-css.test.mjs`, integration `feature-switches-api`, `pro-refund`, `ops-tip-reverse`, `account-api`, database `feature-switches`; e2e `ops-pro-payments`, `ops-tip-reverse`, `ops-switches` (desktop, mobile, @alone). Not run: the full e2e and integration suites (CI), burn-in.
- Left: the `payment_reversed` issue summary (server words) still names the partner on the staff screen; not changed here.

# Current handoff: admin UI audit fixes (15 November 2026)

- Branch `fix/ui-audit-ops`; PR into `dev`, not merged, merge after #242. Web and `packages/ui` CSS/markup only; no migration, no API change. New `tests/e2e/ops-layout.spec.ts`; pricing e2e tests click the new "…" openers.
- Passed: web unit tests (incl. `route-css.test.mjs`), UI tests, typecheck, lint; affected e2e on lane 8 (desktop, mobile, @alone), `ops-layout.spec.ts` five times. Not run: the full suite (CI) and burn-in of the other changed specs.

# Current handoff: dashboard UI audit fixes (15 November 2026)

- Branch `fix/ui-audit-dashboard`; PR into `dev`, not merged (after #242). Before/after screenshots at 320, 390 and 1440 were taken on e2e lane 7 against throwaway containers (removed). The PR body maps every audit item to fixed or left, with the reason.
- Verified: web unit tests, typecheck, lint, format, `route-css.test.mjs`, the new and changed e2e specs (burn-in flakes only in sign-up/loading timing while the machine's load average was ~80), and the related dashboard specs.

# Current handoff: UI audit fixes, behaviour and words (15 November 2026)

- Branch `fix/ui-audit-behaviour-copy` from `origin/dev`. Audit items: the dashboard shell sends only a signed-out answer (401) to Sign in; a server or network failure shows "We couldn’t load your dashboard" with Try again (`lib/dashboard-load.ts`, `components/dashboard/load-failed.tsx`). Panel reads now give up after 15 s (`lib/panel-read.ts`): a read that never answered kept Tips and Earnings on a skeleton forever (reproduced in e2e). Home, Tips, Earnings and Withdraw use one error slip with Try again. Copy: no fee policy id on tip detail, no "provider"/"funds-flow approvals" in user words, campaign switch hint on its own line, admin Pages space, enrolment hint without a command, "Staff members" heading, a recap not made yet is neutral.
- No CSS, no migration, no API change. Tests: `apps/web/test/dashboard-load.test.mjs`, `panel-read.test.mjs`, `payment-mode-copy.test.mjs`; e2e `tests/e2e/dashboard-read-failures.spec.ts` plus copy assertions in touched specs. Next: CI, owner review and merge into `dev`.

# Current handoff: the home page's first paint (15 November 2026)

- Branch `perf/home-first-paint` from `origin/dev`; PR into `dev`, not merged. Web CSS split, one unit test, release-check change, `dialogs.spec.ts` opens the dashboard/admin dialogs where their styles now load. No migration, no API change.
- Measured (production build, release-check throttling, cold contexts, lane 6 stack): `/` LCP median 1292 ms before, 1000 after; perf lab `/` 1268-1276 to 964-976, `/@tobi` ~1316 to ~972, `/ops` ~1628 to ~1000, `/dashboard` unchanged (~3530).
- Proved unchanged look: computed styles of every element on 54 page states (public, 15 dashboard, 20 admin pages, and client navigation across areas), desktop and 360 px, before vs after: only handle-dependent differences (automatic cover colour, auto margins).
- Not proven: production numbers (needs a deploy); the dashboard's first visit downloads about 6 KB gzip more CSS (repeated rules), its LCP did not move in the lab.

# Current handoff: the production migration deadlock fix (15 November 2026)

- Branch `fix/deploy-migration-deadlock` from `origin/dev`. Deploy production (main @ `05231073`) failed twice at Migrations with 40P01: drizzle runs migrations 0071–0112 in one transaction, which deadlocked with the old workers' jobs. Each attempt rolled back; production is unchanged.
- `deploy-production.sh` pauses the running `worker-a`/`worker-b` (`docker compose stop`) before migrating; the exit trap starts the same containers again (`docker compose start`) if the deploy stops before the replace step. Staging's `deploy.sh` does the same for `worker`. `release-migrate` keeps `lock_timeout` 10 s and retries 40P01/55P03 up to 3 attempts (5 s, then 15 s apart).
- Passed: fake-docker deploy tests (63, staging and production), database package suite (61), typecheck, lint, Prettier; compose `ps --services --status running`/`stop`/`start`/`up` checked on real Docker (Compose v5.6.1) with a throwaway project. Not proven: a real run on the server. Next: CI, the owner merges into `dev`, staging full pass, `dev` → `main`, re-run Deploy production.

# Current handoff: the backlog merge train, withdraw and audit fixes, missed visits, public boards (12 November 2026)

- Branch `train/backlog` from `origin/dev` at `c4966605` (the Pro train, #190, merged): #191 (`feat/backlog-withdraw-visits`: R1, D1, S1, X1 and missed visits) and #192 (`feat/backlog-public`: coming soon from `PRODUCTION_LAUNCH_AT`, QR print, the tip form restyle and its two proposals) merged in that order with `--no-ff`. Merging it marks both merged. No conflicts.
- No migration. One new route, `GET /v1/me/visits-today` (#191); OpenAPI and access-control docs regenerated (unchanged by the merge, `--check` passes).
- Docs the feature PRs could not add: boards `ComingSoon`, `QrPrint` and `TipForm` copied unchanged into `docs/design/redesign/boards/` and listed in the README; DECISION-LOG entries for both PRs. The Linux visual baselines for the restyled tip form come from the train's CI run.
- Open for the owner: whether the owner's own visits count as missed visits; the two unproven withdraw sentences; the tip form's minimum hint and one line under Tip (built with defaults); the QR Print key purple or black; "opens at midnight" wording.

# Current handoff: merge train 3, the changelog and What's new (6 November 2026)

- `train/3` holds the six changelog PRs (#160, #164, #166, #162, #169, #163) on top of dev with trains 1 and 2. Merging it marks each of them merged.
- One migration after `0083_reversal_partner_keeps_fee`: `0084_changelog` (two new tables, the permission checks re-added with the two new names, and the owner and editor grants). Additive.
- Resolutions worth knowing: the serious-action catalogue has fourteen actions; the dashboard menu reads Home, Tips, My page, My QR, Business, Work, What's new, Settings (Business and Work only when they apply); the phone's What's new link sits after the test-mode pill and before the bell; `deleteAccount` ends business roles and deletes `changelog_reads`.
- Switching it on (owner, after production has the train): `docs/runbooks/changelog.md`. Users see nothing until an entry is approved and live.
- Evidence and every conflict: `.superpowers/program/train3-report.md` (main checkout).

# Current handoff: changelog PR 6, What's new (`feat/whats-new`, #163) (6 November 2026)

- Built on PR 1: the DB reads and the seen marker, the three `/v1/me/whats-new` routes, the menu item, the phone link, the Home slip and the page, and the public-pages guard test. `deleteAccount` now removes `changelog_reads`.
- Unit and the touched integration tests pass. E2E did not run on the builder's lane (lane 8 was in use by `preview`); merge train 3 ran `whats-new.spec.ts` and `dashboard.spec.ts` on lane 3.
- Users see nothing until entries are ingested, approved and live. Evidence: `.superpowers/program/cl6-report.md` (main checkout).

# Current handoff: changelog PR 5, the admin screens (`feat/changelog-ops-web`, #169) (6 November 2026)

- Built on PR 4: "Changelog" sits in the admin menu's Email and records group, for `changelog.edit` or `changelog.publish`.
- `/ops/changelog` has the All / Drafts / For users / Staff only filters (`?view=`), state stamps, "Waiting in Approvals" and "Edited since asking".
- `/ops/changelog/[number]` edits the staff text, the user text and who sees it, previews the exact user line, flags provider names and regulatory claims by the field, and offers Approve (publish) or Ask for approval (edit), plus Withdraw.
- `OpsChangelogRow.editedSinceAsking?` is added to PR 4's admin operation.
- Verified by the builder: lint, typecheck, format, `pnpm test`, 130 touched integration tests, and e2e `ops-changelog` (7) with `ops-screens`, `ops` and `ops-usernames` (27/27 on a clean lane database). Evidence: `.superpowers/program/cl5-report.md` (main checkout).

# Current handoff: changelog PR 4, the admin API and approval (`feat/changelog-ops-api`, #162) (6 November 2026)

- Admin operations in `operations/changelog-admin.ts`: list, read, edit, approve and withdraw.
- `askPermission` on serious actions, so editors ask with `changelog.edit` and publishers decide with `changelog.publish`. An editor never runs it alone: with nobody to approve they get `APPROVAL_NO_APPROVER`. A requester must still hold the ask permission at approval.
- `changelog.publish` was the twelfth serious action on its branch; on dev after merge train 3 it is the fourteenth (after train 2's `business.verify` and `tip.reverse`).
- Six `/v1/ops/changelog` routes, plus the 409/404/422 error mappings. Evidence: `.superpowers/program/cl4-report.md` (main checkout).

# Current handoff: changelog PR 3, the CI sender and sync (`feat/changelog-ci`, #166) (6 November 2026)

- `scripts/changelog-client.mjs`: signing matches the API's pinned fixture; the body is cut by UTF-8 bytes to stay under 128 KiB; one retry on a network error or 5xx.
- `scripts/changelog-send.mjs` and `.github/workflows/changelog-draft.yml`: PRs merged into dev, plus a hand-run resend.
- `scripts/changelog-sync.mjs` and `.github/workflows/changelog-sync.yml`: git ancestry, and a 14-day stuck warning by commit date.
- "Changelog" steps in `deploy-production.yml` and `deploy-staging.yml`, with `continue-on-error`; the staging one comes before the staging-pass record.
- The PR template gains `## For users`; `docs/runbooks/changelog.md`.
- Nothing is switched on until `CHANGELOG_SIGNING_SECRET` and `CHANGELOG_API_URL` are set (runbook). Evidence: `.superpowers/program/cl3-report.md` (main checkout).

# Current handoff: changelog PR 2, signed ingest (`feat/changelog-ingest`, #164) (6 November 2026)

- `recordChangelogDraft`, `pendingForRelease` and `markReleased` in `packages/database/src/operations/changelog.ts`.
- The HMAC signature check (`apps/api/src/changelog/changelog-signature.ts`; 300 s window, constant time).
- `POST /v1/webhooks/changelog/{drafts,pending,releases}`: 404 without `CHANGELOG_SIGNING_SECRET`, 401 `CHANGELOG_SIGNATURE_INVALID` before parsing, 128 KiB raw body, `changelog_ingest` 60/min.
- The new access kind `ci-signature`; threat model A12; the secret is passed blank in the production and staging composes and env examples.
- The builder's full local integration suite passed except the docker-only backup and base-backup tests (environmental). Evidence: `.superpowers/program/cl2-report.md` (main checkout).

# Current handoff: changelog PR 1, schema (`feat/changelog-schema`, #160) (6 November 2026)

- Contracts: `changelog.ts`, the `changelog.edit`/`changelog.publish` permissions and five error codes.
- Migration `0079_changelog` (renumbered `0084_changelog` in merge train 3): `changelog_entries` and `changelog_reads`, the permission checks, and the grants (owner both, every role but release_check gets edit).
- The `changelog.publish` serious action moved to PR 4. Evidence: `.superpowers/program/cl1-report.md` (main checkout).

# Current handoff: merge train 2, TipMe for businesses (6 November 2026)

- `train/2` holds the 13 business PRs (release 1, and release 2's foundation, reversals, share agreement and business balance) on top of `train/1`. Merge #161 first; merging this marks each of the 13 merged.
- Migrations after train 1's `0080_supporters`: `0081_business`, `0082_business_release2`, `0083_reversal_partner_keeps_fee`. All flags default off.
- Integration fixes on the train: B5's manager note report resolves B7's note reference (`noteTipOf`); B3's `endMembership` ends the share (`endShareAgreements`); B4's `/b/` reads use B2's `business:<slug>` tag; the quote gate (train 1) is owner-aware (R2-B) and holds R2-A's below-zero pause; the bank-change email keeps M2's design with R2-B's business variant. The e2e stand-ins for other lanes' routes are gone.
- Still open from the PRs: R2-B's live funds flow (business withdrawals are pretend-only), refunds and chargebacks (D-05), and the owner questions in each builder report.
- Evidence and every conflict: `.superpowers/program/train2-report.md` (main checkout).

# Current handoff: merge train 1 (6 November 2026)

- `train/1` holds 11 reviewed PRs on top of dev `44fcd42c`. Merging it marks each of them merged.
- Migrations after dev's `0078_handle_take_backs`: `0079_tip_start`, `0080_supporters`. Both additive.
- Resolutions worth knowing: Withdraw keeps live updates' "Check what you can withdraw" state inside W1's instrument (amber lamp, `Check again` button); Settings > Tip amounts keeps the start amount inside the live form; the threat model's share-card row is P12.
- Evidence and every conflict: `.superpowers/program/train1-report.md` (main checkout).

# Current handoff: username reservation PR 2, take-backs (6 November 2026)

- Branch `feat/username-takebacks`, test lane 4, merged with `origin/dev` at `b86c7b99`, committed, not pushed. Additive migration `0078_handle_take_backs`: a new table, a foreign key from `handle_reservations.take_back_id` added `NOT VALID` then validated, and `issues_kind` widened the same way. Regenerate it with drizzle-kit if another migration lands first.
- Deploy the web first (every new profile and ops field is optional), and not to production before the terms' "Your username" section is on `main`.
- The worker now reads optional `WEB_REVALIDATE_URL` and `WEB_REVALIDATE_SECRET` (passed in both compose files); without the secret, cached pages refresh within 5 minutes.
- Evidence and rulings: `.superpowers/program/b2-report.md` (main checkout).

# Current handoff — live updates PR 2: plan, withdrawals and banners (5 November 2026)

- Branch/worktree: `feat/live-updates-2` / `.worktrees/live-updates-2`, from `origin/dev` at `931a545`, test lane 5. Committed, not pushed. Plan `docs/superpowers/plans/2026-11-04-live-updates.md` Tasks 13-15. No migration.
- Built: worker mappings (payout paid/failed, freeze opened/released, the switch to all, payout start, payout setup sweep, weekly reports); API publish points (profile, withdrawals, payments, account); `GET /v1/me/withdrawal-quote?scope=local` so a live re-read never calls the payment partner; the web side (shell, Withdraw, Home, Settings dirty-form rule, QR studio, reports, bell).
- Evidence and rulings: `.superpowers/program/c2-report.md` (main checkout).
- Next: review, then PR 3 (Task 16, staff stream).

# Current handoff — public boards PR 1, app icons (6 November 2026)

- Branch `feat/app-icons`, test lane 9, from `origin/dev` at `246bebb2`, committed, not pushed.
- `HEART_MARK` lives in `apps/web/src/lib/wordmark.ts` (so a node test can load it) and is re-exported by `brand.tsx`; `apps/web/test/brand-heart.test.mjs` fails if `icon.svg` drifts.
- The icon route answers 404 itself for unknown names: `dynamicParams` is not compatible with `cacheComponents`. Both files prerender (`●` in the build output).
- `next/og` ignores the CSS `inset` shorthand: absolutely placed layers need `top`, `left`, `width` and `height`.
- Next links the Apple icon as `/apple-icon?<hash>`; the gates exempt the path `/apple-icon` exactly.
- Evidence: `.superpowers/program/pub6-report.md`, PR 1 section (main checkout); PNGs in `.superpowers/program/pub1-icons/`.

# Current handoff — public boards PR 6, the claim moment (6 November 2026)

- Branch `feat/claim-moment`, test lane 9, from `origin/dev` at `bf6629f8`, committed, not pushed. No migration, no contract change.
- `HandleClaim` calls `markClaimed(handle)` after the 2xx from `POST /v1/me/page`; `WelcomeView` calls `takeClaimed` once (layout effect, ref-guarded against React's development double-run) and draws `ClaimMoment` over the hello step, which is `inert` meanwhile. The marker holds the handle only and is deleted on first read, so a reload, another tab or another device never replays it.
- Hand-over: 1600 ms, or any tap, any key, Continue or Escape; focus goes to the hello heading one task later (so a tap's mousedown cannot steal it).
- The `SignUpCelebration.dc.html` board was not on disk to copy into `docs/design/redesign/boards/`; the decision log records the rulings from the plan's written design.
- Lane 9's API port is 4190, on the Fetch spec's blocked-port list: server-side fetches from Next to the API fail with `bad port`, so public-page checks fail on lane 9 only (`tests/lane.ts`).
- `pnpm test` builds the web without the e2e settings, and `node scripts/build-e2e.mjs` then replays that turbo cache entry (the hash does not include the e2e API origin): the e2e web calls `localhost:4000` and every sign-in fails. After `pnpm test`, rebuild with `rm -rf apps/web/.next && TURBO_FORCE=1 node scripts/build-e2e.mjs`.
- Evidence: `.superpowers/program/pub6-report.md` (main checkout).

# Current handoff — Make it yours, PR B: the Pro starting amount (5 November 2026)

- Branch `feat/miy-start-amount`, test lane 2, not pushed. Additive migration `0078_tip_start` (renumbered `0079_tip_start` in merge train 1) (one nullable column and a check, no backfill), generated with drizzle-kit after rebuilding `@tipme/contracts`; regenerate if another branch takes 0078 first.
- The check uses `coalesce(tip_start_minor = ANY (tip_presets_minor), false)`: `= ANY (NULL)` is NULL, which a CHECK would let through.
- Lapse: a page that leaves Pro keeps `tip_start_minor`; the API sends no `startMinor`, so the form starts on ₦2,000. It comes back with Pro. A start whose amount fell under the floor is not sent either.
- Deploy the API with or before the web: an older API's strict `tipAmountsSchema` refuses `startMinor` with a 400. The web sends it only when a start is or was chosen, so only those saves fail in between. An old web against the new API omits `startMinor`, which keeps the saved start while it is still offered.
- No fee, minimum, quote, checkout or ledger change. No regulatory decision is implied.
- Evidence: `.superpowers/program/miy-b-report.md` (main checkout).

# Current handoff — repeat supporters PR 3 (6 November 2026)

- Branch `feat/repeat-supporters`, test lane 8, not pushed. Additive migration `0078_supporters` (renumbered `0080_supporters` in merge train 1) (two new tables, no column on any money table), generated with drizzle-kit after rebuilding `@tipme/contracts`. If another migration merges first, regenerate it as the next number; never rename it.
- Deploy order: the web reads `recognition` and `recognised` as optional, so the web can go first. The intent request is `.strict()`: after an API rollback to a version without `supporterKey`, a tab that ticked the box gets a 400 (untick and retry works), as with `noteMayShow`.
- Fingerprints of requests without a key (or without a name) are byte-identical to dev's (test). A key adds `'s', sha256hex` to the fingerprint, so adding or changing a key on a replayed idempotency key is a conflict.
- `SUPPORTER_RECOGNITION` (default `on`) is wired into both compose files and the env examples. D-07 is open: whether production keeps it on is the owner's call (`docs/runbooks/supporter-recognition.md`).
- Not done here: the recipient's "Your supporters" list (PR 4); the Pro additions board copy and its PR 1 decisions parts (PR 1, Task 1.0).
- Verified: commands and counts in `.superpowers/program/pro3-report.md`.

# Current handoff — public boards PR 2, share cards (6 November 2026)

- Branch `feat/share-cards`, test lane 8, from `origin/dev` at `246bebb2`, committed, not pushed.
- `HEART_MARK` is added to `lib/wordmark.ts` and `brand.tsx` exactly as `feat/app-icons` adds it (and its `brand-heart.test.mjs`), so whichever PR lands second rebases with identical hunks.
- Fonts: static TTF subsets in `apps/web/src/fonts/og/` (pinned commits and sizes in `docs/third-party-component-register.md`). Turbopack emits them as server assets from `new URL('../fonts/og/…', import.meta.url)`; checked under `next start` (the e2e server).
- `next/og` falls back to another font word by word and drops the space after a fallback word. DM Serif Display has no Ọ or Ẹ, so `lib/font-cmap.ts` reads its character map and a name it cannot draw whole is set in Manrope Bold. Combining accents (Ẹ̀, ọ́) are drawn without mark positioning, so they sit slightly off their letter.
- The general card's bytes are drawn once per process in the route and match the prerendered `/opengraph-image` byte for byte (asserted in `share-cards.spec.ts`).
- Evidence: `.superpowers/program/pub2-report.md` (main checkout); PNGs in `.superpowers/program/pub2-cards/`.

# Current handoff — public boards PR 4, QR studio (6 November 2026)

- Branch `feat/qr-studio-restyle`, lane 4, committed, not pushed. Web only; nothing about payments, plans or the QR link changes.
- The studio's only `role="status"` line now sits under the Upgrade panel and before every list, at every width (one DOM order); it stays mounted.
- Designs: three fieldsets, "Patterns", "Cards", "Photo", in the API's order; an unknown `kind` joins Patterns. All radios share one `name`, so arrow keys cross groups.
- `drawQrCard` letters the Free card in the page's `--font-manrope` family (next/font names it `"manrope"`) after `document.fonts.load`, waiting at most 3 s, else Arial. Pro designs (server pictures) are unchanged. The code's pixels are unchanged: unit decode test plus the e2e scan of the free canvas.
- Verified locally: format, lint, typecheck, `pnpm test` (web 352/352), `tests/e2e/qr.spec.ts` 9/9 on lane 4. The full e2e suite was not run locally (6 Nov overload rule); CI runs it.

# Current handoff — TipMe for businesses, PR B1 (6 November 2026)

- Branch `feat/business-b1`, lane 4, committed, not pushed, based on `feat/business-b0`. No migration; no money path touched.
- API: `POST /v1/me/businesses` (needs a confirmed sign-in email: `EMAIL_VERIFICATION_REQUIRED`; opens `business_waiting` with subject `{ businessId, userId }`), `GET/PATCH …/:id`, `POST …/:id/locations`, `PATCH …/locations/:locationId`, `POST …/locations/:locationId/close`, `GET …/:id/managers`, `POST …/managers/:managerId/remove`. Slugs lock once the business is not pending. Removing a manager locks the business row so the last owner always stays.
- Web: `/health/release` now has `business: boolean`; the web reads it per request (Suspense slot, cached a minute) for `/for-businesses` and the header. `sections.ts` cards take an optional `onChange` so a write updates the page. The dashboard re-reads business roles on the `tipme:business-roles-changed` event.
- Verified: commands and counts in `.superpowers/program/b1-report.md` (main checkout). Only the touched e2e specs were run locally (overload ruling); CI runs the full suite.

# Current handoff — TipMe for businesses, PR B2: the admin side (6 November 2026)

- Branch `feat/business-b2`, lane 5, committed, not pushed; based on `feat/business-b0`. No migration.
- Staff see contacts masked (`f•••@domain`, phone last 4). The full contact and managers' emails need `private.view` and a reason, audited as `business.reveal` in the same transaction.
- Suspend/restore: `businesses.manage`, a reason, fresh code, audited. Suspending a waiting business is `BUSINESS_NOT_VERIFIED`; repeating either is a no-op. Attribution stops because B0's `tippableMember` reads the status. No money moves, and since 28 Dec 2026 (owner) none leaves either: while suspended the business can't withdraw or change its bank, a withdrawal not yet started waits for staff, and its owners see staff's reason, as for a suspended Giving organisation.
- `business.verify` is in `SERIOUS_ACTIONS` (count 11) and wired in the gating test. The business's own managers can't decide it. Verifying a business that isn't waiting is refused at asking (`INVALID_INPUT`, on the wire `VALIDATION_FAILED`).
- Contract additions (additive): `opsBusinessListQuerySchema`, `OpsBusinessContact`. `ProfileRevalidator.revalidateBusiness(slug)`; the web's `/api/revalidate` accepts `{ business }`.
- Evidence: `.superpowers/program/b2b-report.md` (main checkout).

# Current handoff — TipMe for businesses, PR B3 (6 November 2026)

- Branch `feat/business-b3`, lane 2, committed, not pushed. No migration (B0's tables); contracts gain `invitationAnswerSchema`, `MyInvitations`, `InvitationAccepted` and `NotificationView.invitationId` (additions only).
- Invitations: email, one-time link, or a TipMe username (search shows a public card of live, public pages only). Codes are 16 base32 characters, kept only as sha256, sent in request bodies and in the email link's fragment (`/dashboard/work#join=`), single-use, 7 days, revocable; every bad answer is `INVITATION_INVALID`. A username or proven-email invitation also notifies in the app and can be answered by id on Work. A link is answered only with its code.
- Blocking: the invited person can stop a business inviting them (declines what is open). By username the business gets `INVITATIONS_BLOCKED`; by email the invitation is made but nobody is told, so an address never reveals an account.
- Membership: remove (manager) and leave (self) end the membership and its open shift at once; tips, balance and notes are untouched. Deleting an account ends memberships, shifts, manager seats and blocks, and is refused with `BUSINESS_LAST_OWNER` for the only owner of a verified or suspended business.
- Shared files touched outside B3's own: `business.module.ts` (the mail sealing provider), `work-view.tsx` (invitations above the workplaces), `dashboard-shell.tsx` (keeps `#join=` through sign-in; Work link while one is kept), `notification-bell.tsx` (a link for invitation notices), `settings/sections/data.tsx` (the refusal's words).
- Evidence: `.superpowers/program/b3-report.md` (main checkout). Full e2e not run locally (overload ruling); CI runs it.

# Current handoff — TipMe for businesses, PR B4 (6 November 2026)

- Branch `feat/business-b4`, lane 0, committed, not pushed. No migration. Money unchanged: the tip goes through today's quote, intent and posting; the member id is a label B0's `createPaymentIntent` checks.
- Contract changes beyond the plan: `tipIntentRequestSchema.businessMemberId` drops a malformed value instead of refusing the intent (B0's test changed to match); `PublicStaffTipPage.profile` gains `tippingOpen`; new `StaffPageRedirect`, `BusinessPersonMatch`, `businessPeopleQuerySchema`. `searchBusinessPeople` takes `options` (the payment-account rule) before `now`.
- `/v1/b/` is added to the API's uncredentialed cross-origin paths (the browser calls the search). The `people` route is declared before `:location`, so a location slugged `people` would be shadowed: B1 should refuse that slug.
- Nothing in the API calls `/api/revalidate` with `{ business }` yet; business pages fall back to a 30 s cache. B3/B6 can call it on join, leave and shift changes.

# Current handoff — TipMe for businesses, PR B5: notes after paying (6 November 2026)

- Branch `feat/business-b5`, lane 7, committed, not pushed. Off B0 (`3888c8e6`); no migration.
- The note never touches the tip: one `INSERT … SELECT` from the paid, attributed tip within 7 days (`ON CONFLICT DO NOTHING`), so a race writes one note; anything else is `NOTE_NOT_OPEN` (404). Text with links, emails or phone numbers is refused (400, `fields: ['body']`).
- A report (member: any of their memberships, past or current; manager: owner or that location's manager) inserts the flag and opens `business_note_reported` in one transaction. A pending or removed flag hides the note from the business (`noteShownToBusiness`); restored shows it again. A decision is final: a later report of a restored note changes nothing.
- Staff read the words only via `POST /v1/ops/business-notes/:tipId/reveal` (`private.view`, reason, audited `business_note.reveal`); review needs `issues.resolve` and resolves the issue. The generic issue reveal no longer offers the supporter's private message or name on this kind (`evidence.ts`).
- Open: the Work page draws cards from B3's `GET /v1/me/work` (mocked in the e2e); a person with no current membership has no Work page, so their old notes are API-only until then. Evidence: `.superpowers/program/b5-report.md` (main checkout).

# Current handoff — TipMe for businesses, PR B6 (6 November 2026)

- Branch `feat/business-b6`, lane 8, committed, not pushed. No migration, no money change.
- Contracts: `ShiftState` (`{ onShift, startedAt? }`), what each shift route answers. `startShift`/`endShift` also return `{ businessSlug, changed }` for the revalidation; the actor is `{ userId, as: 'self' } | { userId, as: 'manager', businessId }`.
- Rulings: a start is refused at a business that is pending as well as suspended (`BUSINESS_NOT_VERIFIED`); ending is always allowed. A closed location answers 404 `NOT_FOUND`.
- `BusinessModule` imports `ProfilesModule` for `ProfileRevalidator`; `revalidateBusiness` is byte-identical to B2's, so the two merge cleanly. The web route's `{ business }` branch is B2's/B4's; until one merges the call is refused (best effort, logged).
- The Work and Business cards render once B3's `GET /v1/me/work` and members list and B1's detail are on the branch; the e2e answers those three reads from the database.

# Current handoff — TipMe for businesses, PR B7: what the business sees (6 November 2026)

- Branch `feat/business-b7` off `origin/feat/business-b0` (8e7a9752), lane 5, committed, not pushed. No migration, no money change.
- API: `GET /v1/me/businesses/:id/insights` and `…/notes` (`?locationId&week`, a manager of that location; anything else 404), `PATCH /v1/me/work/:memberId/share-amounts` (the person, CSRF). Operations in `packages/database/src/operations/business-insights.ts`.
- Privacy rules, each tested: counts through `shownCount` (1 and 2 read "Fewer than 3"); people with under 3 tips sort together by name; complementary suppression (`withheldCounts`): the smallest shown counts are withheld ("Hidden to protect a colleague's privacy") until no one's count follows by subtraction, else only the total (`peopleHidden`); naira only with `share_amounts` and 3+ tips; people who left count in the total and hours only; reported-unreviewed and removed notes hidden; top tag needs 3+ visible notes and the tag on 3+; busiest needs 3+ tips in the window; dates only.
- Note references: the business gets `businessNoteRef(tipId)` in `BusinessNoteView.tipId`, never the tip id (UUIDv7 carries the time). **B5's manager report route must resolve it with `noteTipOf(db, businessId, ref)`** before calling `reportNoteAsManager`.
- Web: Business sections `this-week` and `notes`, Work section `share`. The e2e spec answers B1's business detail and B3's Work list and B5's report route itself.
- `setShareAmounts` builds `MyMembership` itself; swap to B3's `myMembership` when both are on dev.
- Evidence: `.superpowers/program/b7-report.md` (main checkout).

# Current handoff — TipMe for businesses, PR B8: codes (6 November 2026)

- Branch `feat/business-b8`, lane 2, committed, not pushed. No migration. Contract change (additive, B8-only consumer): `BusinessCodes.business` `{ name, slug }` and `location[].slug`, `location[].name`.
- Codes print only for a verified business; the API refuses otherwise and the web draws nothing. Badges are per active membership whose page is active; someone who left has none (their old badge leads to their own page through B4's redirect, M2, not on this branch).
- Every code is `location.origin` + the API's path (which carries `?src=qr`), as `/dashboard/qr` does. `apps/web/test/business-sign.test.mjs` and `tests/e2e/business-codes.spec.ts` decode the drawn pixels back to that URL.
- The e2e spec answers B1's `GET /v1/me/businesses/:id` and B3's `GET /v1/me/work` with fixed shapes, since neither route is on this branch; the codes route is real.
- Verified: commands and counts in `.superpowers/program/b8-report.md` (main checkout). Full e2e suite not run locally (overload ruling); CI runs it.

# Current handoff — TipMe for businesses, PR R2-B (6 November 2026)

- Branch `feat/business-r2-b`, lane 2, off local `feat/business-r2-a` (`92dff2ec`), committed, not pushed. No migration.
- Money: a business's balance is the sum of its `business_payable` less its payouts in flight (`businessBalanceIn`). Its withdrawals run the person's code path (`packages/database/src/operations/payouts.ts` `requestFor`): replay before any partner read, owner check, switch, foreign-provider check, route, one partner read outside the transaction, then the `businesses` row lock, replay, owner re-check, switch, holds, `BALANCE_BELOW_ZERO`, min(ledger, partner − queued), ₦2,000 minimum, the `payouts.start` job. Paid debits `business_payable`. Person payouts, payloads and fingerprints are byte-identical to before.
- Holds: no business holds exist (would need a migration). `holdsOf` counts any owner's `account_takeover` hold (owners removed after the payout was requested included at start time); a takeover freeze also opens `payout_held` for the owner's businesses' unstarted payouts. An `in_debt` failure on a business payout opens the issue without a hold.
- Live partner: no business payment account is created, so a live quote reads `setup_needed` and requests refuse `PAYOUT_SETUP_NEEDED`. Shares are collected into the person's own partner account, so a business account would hold none of them (open question in the report).
- Verified: commands and counts in `.superpowers/program/r2b-report.md` (main checkout). Full e2e not run locally (overload ruling); touched specs ran on lane 2.

# Current handoff — TipMe for businesses, PR R2-A (6 November 2026)

- Branch `feat/business-r2-a`, lane 6, off `feat/business-r2-0` (`f13146bb`), committed, not pushed. No migration.
- Money: with `BUSINESS_SHARES_ENABLED` off nothing writes a share row, so every payment posts exactly today's lines (golden test). A share row on a tip is posted as `business_payable` in the payment's own transaction, whatever the flags say later (the supporter was told). `reverseTip` (`packages/database/src/operations/reversals.ts`) locks the tip, then profiles, then businesses; posts one `reversal.<eventId>` transaction mirroring what is left of each payment line (in proportion for a partial refund, remainder kobo on the person's line); repeats are no-ops; more than what is left is `TIP_NOT_REVERSIBLE`. Below zero: `requestWithdrawal` refuses `BALANCE_BELOW_ZERO`, `withdrawalQuote` reads `paused/reversal`, one `balance_below_zero` issue per balance per reversal. Never automatic: only `tip.reverse` from an open `payment_reversed` issue.
- Left for others: R2-B must lock the `businesses` row in business withdrawals and refuse `BALANCE_BELOW_ZERO` below zero (`businessBalanceIn`), and handle `account-mail.ts` `personOf` for business payouts. R2-C2 must update the release-1 readers that treat `recipient_net_minor` as the person's (dashboard, export, reports, notifications, `tip.succeeded` outbox payload); `balance.ts` confirming and the tip-list payout already subtract the share here. R2-D: `flagPaymentReversal` holds each split person of a team tip (untested until team tips exist).
- Verified: commands and counts in `.superpowers/program/r2a-report.md` (main checkout). Full e2e not run locally (overload ruling); no UI changed.

# Current handoff — TipMe for businesses, PR R2-C1 (6 November 2026)

- Branch `feat/business-r2-c1`, lane 3, off `feat/business-r2-0` (`f13146bb`), committed, not pushed. No migration. No money moves: shares are only agreed here; R2-A posts them and R2-C2 snapshots them on tips.
- Rules kept from R2-0: `proposed_at` is the database default; `accepted_at` is the database's `now()`; the start date is computed from the database's `now()`; accepting a change is one transaction (old agreement's `superseded_by` first, then the successor's `accepted_at`); "in force" is only `tipme_share_agreement_at`; agreements are never edited or deleted (a lapsed proposal is closed with `withdrawn_at`).
- What the business sees (coordinator's ruling, 6 Nov): its own proposal reads `pending` until the start date whatever the staff member did (accepted, declined or unanswered); from then only the outcome (`in_force` with the split, or `no_change`). A staff counter-suggestion shows at once. Derived from the rows and the database's now() (`VISIBLE_PENDING` in the operations file), no schema change; a counter is told apart because it declines the proposal in the same transaction (`declined_at` = the counter's `proposed_at`). While a proposal reads pending, another is refused with the same `SHARE_NOT_ALLOWED`. The business can't withdraw a proposal (the route is gone): withdrawing one already answered would give the answer away. At most one change takes effect per Lagos calendar month (`SHARE_CHANGE_TOO_SOON`). A proposal lapses at its start date. A report opens a `share_report` issue (one a day per person, ids and fixed words only); the words stay in `share_reports`.
- Leaving (M16): `endShareAgreements(tx, memberId)` is exported and tested, but B3's `endMembership` is not on this base, so the call is not wired yet (a recorded follow-up after B3 merges).
- Verified: commands and counts in `.superpowers/program/r2c1-report.md` (main checkout). The full e2e suite was not run locally (machine overload ruling); CI runs it.

# Current handoff — TipMe for businesses, PR R2-0 (6 November 2026)

- Branch `feat/business-r2-0`, lane 6, off `feat/business-b0`, committed, not pushed. One migration, `0079_business_release2`: generated with drizzle-kit after rebuilding contracts and domain, with hand-written guard triggers appended (as 0078 appended its grant). No backfill. `profile_id` becomes nullable on `tip_quotes`, `payment_intents`, `tips` (team tips name `team_location_id` instead), and on `payment_accounts`, `payout_destinations`, `payouts` (a business owns them through `business_id`); each has an exactly-one check. `ledger_accounts_identity` is dropped and re-added with `business_id`; existing rows keep their identity (tested by replaying the two statements).
- Money: unchanged with both flags off. Release 1 paths that read those `profile_id`s now go through `personOf()` (`packages/database/src/operations/owner.ts`), which stops with `NOT_A_PERSON` on a row with no person; no such row can exist until R2-B or R2-D writes one. `createPaymentIntent` answers a team quote as `QUOTE_NOT_FOUND`. The payout-destination sweep skips a business's destination. The ledger account lookup ignores business accounts.
- Database guards for later lanes: a share row only on a tip made at the agreement's membership, in force at tip time, for the member's business, with the exact rounded-down share of the net (append-only); team splits only to members of the tip's location and their own page, adding up to the net at commit (append-only); a table assignment only to a member of the card's location on their own shift; a reversal names a payment of the same tip in its currency, and at commit all reversals of a payment mirror its sides and take back at most what it put on each account (a refund then a chargeback can't take the money twice); a share agreement's terms are frozen and it is never deleted, an answer, end or successor is set once, `proposed_at`/`accepted_at` take the database clock (fixtures backdate with `SET LOCAL tipme.allow_backdate = 'on'`), a successor is the same member's accepted agreement starting later; "in force at a time" is `tipme_share_agreement_at(member, at)` (the `share_agreements_latest_accepted` index means the newest accepted one, which may not have started); an entry's `business_id` matches its account's; only a business holds `business_payable`.
- Not done here (by design): postings, reversals, routes and UI (R2-A..R2-E). The old tip-list payout (`requestPayout` with `payout_items`) is person-only; a business payout must use the balance path (R2-B).
- Verified: commands and counts in `.superpowers/program/r20-report.md` (main checkout). The full e2e suite was not run locally (machine overload ruling); CI runs it.

# Current handoff — TipMe for businesses, PR B0 (6 November 2026)

- Branch `feat/business-b0`, lane 6, committed, not pushed. One additive migration, `0078_business` (generated with drizzle-kit after rebuilding contracts; the owner grant for `businesses.manage` is appended by hand, as 0073 did). No backfill; tips gain two nullable columns and a check.
- Money: unchanged. A tip made at a business still credits `tips.profile_id`; the member and location are a label no posting reads. A bad or stale `businessMemberId` is ignored. Fingerprints without a member are byte-identical to before; a retry after the membership ended replays the tip instead of conflicting.
- Flag: `BUSINESS_ENABLED` is off by default (compose passes it as `false`). Off, every business route is 404 and the checkout drops `businessMemberId`. The e2e stack turns it on. The value is `true`, not `1`.
- Lanes: each owns its controller file (registered empty in B0), its `sections.ts` lines, its `globals.css` markers (`business:B1` to `business:B8`) and its `apps/web/src/lib/business/<lane>-api.ts`. Seed with `packages/database/test/integration/business-fixtures.mjs` and `tests/e2e/business-fixtures.ts`.
- Not done here (by design): `business.verify` is not in `SERIOUS_ACTIONS` yet, because the catalogue test needs every action wired; B2 adds it with its registration. `NotificationView` has no invitation id yet (B3 adds it with its notification writes).
- Verified: commands and counts in `.superpowers/program/b0-report.md` (main checkout). The full e2e suite was not run locally (machine overload ruling); CI runs it.

# Current handoff — animated covers (5 November 2026)

- Branch/worktree: `feat/animated-covers` / `.worktrees/animated-covers`, merged with `origin/dev` at `1cb0cad`, committed, not pushed. Additive migration `0077_cover_animation` (journal idx 77; two nullable columns and a check, no backfill), regenerated with drizzle-kit after rebuilding `@tipme/contracts`. Deploy the API right after the web: in between, the old API's strict schema refuses `animation` with a 400.
- Free: Drifting, Rising, Ripple, played once. Pro: all six, any colour, "Plays once" or "Slow loop". The server refuses Pro-only choices (`COVER_DESIGN_PRO_REQUIRED`); a page leaving Pro shows the still frame and keeps its choice.
- The Pro page's sample is the real `ProfileCover` (Drifting on Free, Night sky on Pro), so it follows the reduced-motion and forced-colours rules.
- Perf, cold (fresh context per sample, lane 3, throttled phone, Tobi on Pro with Night sky on a loop, motion allowed): `/@tobi` 1112, 1088, 1092 ms; LCP element `p.profile-bio`. Not a field measurement.
- Evidence: `.superpowers/program/e-merge-report.md` (main checkout).

# Current handoff — Make it yours: consent and the thank-you line (5 November 2026)

- Branch `feat/make-it-yours`, test lane 2, one PR into `dev`. One migration, 0076, regenerated with drizzle-kit against the merged schema; `migration-journal.test` passes. Animated covers regenerates as 0077 after this merges.
- Consent never makes a note public by itself: only the receipt flag reads `may_show` until PR D.
- Rollback: the intent request is `.strict()`. After a rollback to a version without `noteMayShow`, a tab already showing the new form gets a 400 when the supporter ticks the box (untick and retry works). Blue/green moves web and API together, so only a rollback hits it.
- The thank-you field has no native `maxLength`: the browser counts UTF-16 units, so 140 would stop an emoji line at 70. The counter (on the cleaned line), the check and the server all use code points.
- Invisible format characters are removed from the line, keeping a zero-width joiner only inside joined emoji; tag characters go too, so a subdivision flag (Scotland) shows as a plain black flag.
- Not done, for the owner: staff have no route to clear an abusive line (a suspended page's line is hidden from receipts); the bio still has no link check; the receipt slip has no entrance animation (the receipt rises in, the slip is there at once).
- Verified: commands and counts in `.superpowers/program/miy-build-report.md` and the PR body.

# Previous handoff — states PR A, primitives (5 November 2026): merged in #124

- Branch `feat/states`, test lane 1, merged in #124. Front end only: `packages/ui`, the design-system page, `preview-states`, review screens. No API, contract, database or payment change.
- `Notice` and `EmptyState` still exist; nothing new imports them. The Linux design-system baselines came from CI's render (43e3cf0).
- `.tm-field-error` is now black text with the red in the field's edge, and invalid fields shake once (not with reduced motion): this reaches every form, not just the specimen.
- Evidence: `.superpowers/program/states-a-build-report.md` in the main checkout.

# Current handoff — live updates PR 1 (5 November 2026)

- Branch/worktree: `feat/live-updates` / `.worktrees/live-updates`, merged with `origin/dev` at `527bce9` and pushed with a PR to dev. Nothing ran against staging or production; the Caddyfile and flag are the owner's deploy steps (`docs/runbooks/production.md` §10). No regulatory decision is implied (D-03, D-08, D-11 stay open).
- Signals only: the browser receives `{type}` and re-reads its existing endpoints. The heartbeat is a `: hb` comment plus a named `hb` event, because EventSource never shows comments to the page.
- Migration 0075 was regenerated against dev; the strict journal test passes.
- Verified results and untested areas: `.superpowers/program/c-build-report.md`.

# Current handoff — partner quote cache (5 November 2026)

- Branch `fix/partner-quote-cache`, lane 3, merged into dev as PR #118. Review: `.superpowers/program/quote-cache-review.md`; build report: `.superpowers/program/quote-cache-report.md`.
- The ledger, holds, the switch and the route are read fresh on every quote; only the partner's answer is cached. A failed invalidation can't serve stale data, because the stamp covers every recorded change. A Redis outage means a direct partner call. The Withdraw page reloads its figures after `INSUFFICIENT_BALANCE` or `WITHDRAWAL_TOO_SMALL`.
- CI follow-up: `e2e (4)` failed its recovery-page axe audit on a social-link chip narrower than the 44px touch target. `apps/web/src/app/globals.css` now sets both minimum dimensions to 44px; the focused desktop recovery test passed on E2E lane 1.
- Open: changes the partner makes that TipMe hasn't recorded last up to 30 s (the withdrawal still checks fresh). No operation sets `REVERSED` yet (TODO in the test). Use a version counter if a recipient's payout count grows large.

# Current handoff — social links (5 November 2026)

- Branch/worktree: `feat/social-links` / `.worktrees/social-links`, not pushed. Lane 0 used for e2e and review:screens.
- Verified: format, lint, typecheck, every unit test, the touched integration files, e2e social-links, accounts and profile-page specs, and review:screens (82 shots). Evidence: `.superpowers/program/social-build-report.md`.
- Open for the owner: the payment partner's written position on adult-platform links, and the Terms' acceptable-use section. Nothing here is legal or regulatory approval.

# Current handoff — bank picker (5 November 2026)

- Branch `feat/bank-picker`, test lane 3, not pushed. Web only: `apps/web/src/lib/bank-{aliases,directory,search}.ts`, `listbox-navigation.ts`, `name-check.ts`, `components/account/bank-picker.tsx`, `get-paid-card.tsx`, a `.bank-picker` block in `globals.css`.
- Popular keys show by code only. The fintech codes (OPay, Moniepoint, PalmPay, Kuda) were not checked against the partner's live list (staging is behind the preview password, which is not to be used), so a key whose code the partner doesn't use simply hides; a unit test pins that.
- The e2e API now lifts the per-IP name-check limit (`RATE_LIMIT_BANK_RESOLVE_PER_HOUR`), as it lifts the others; the 10-a-day limit per person is unchanged.
- The web tsconfig allows `.ts` import extensions, so `node --test` can load lib modules that import each other.
- Verified (commands and counts in `.superpowers/program/bank-build-report.md`): format:check, lint, typecheck, all unit tests, scripts tests, the bank-picker, get-paid, withdraw and cover-settings e2e specs on lane 3, and review:screens.
- Known differences from the board: "fir" doesn't list Fidelity Bank (no fuzzy matching); the no-match sentence uses a curly apostrophe; option B is not built.

# Current handoff — dashboard data (5 November 2026)

- Branch `feat/dashboard-data`, test lane 1, not pushed. Migration 0071 is `CREATE INDEX payouts_profile_created` only.
- A withdrawal records a bank only if the recipient had saved one when asking. The pretend provider needs none, so a pretend payout with no saved bank shows no bank line, while the withdraw form still says "Pretend bank ••0000". That is the rule "never the current bank", not a bug.
- Totals are lifetime and paid-only; "tips", not "people" (no supporter identity is kept).
- Verified (commands in the build report `.superpowers/program/d-build-report.md`): format:check, lint, typecheck, unit tests, the four changed integration files, and the withdraw, dashboard, reports, gaps and tips-list e2e specs. See the report for pass counts.
- Follow-ups: a stored running total if the totals p95 grows; the board's "people" copy; the tips list `at` is still shown to the millisecond (only the cursor keeps microseconds).

# Current handoff — database connection budget (2 November 2026)

- Branch/worktree: `fix/db-connection-budget` / `.worktrees/db-budget`, from `origin/dev`. Pushed; PR to dev open. No migration. Nothing ran against staging or production.
- One pool per API process, readiness included. `adaptPoolToServer` reads the limit at startup and every minute; 53300 halves the pool for 60 s and backs off new connections. Outbox jobs now retry on database unavailability only.
- Verified results, untested areas and the owner's options are in `.worktrees/db-budget-report.md`.
- Assumption to replace: the margin of 7 (5 of Aiven's sessions, 2 spare) until `backend_type` is read on production.

# Current handoff — admin roles, final review fixes (2 November 2026)

- Branch/worktree: `feat/admin-roles` / `.worktrees/admin-roles`, committed, not pushed. C1 came in by merging dev (PR #97). Nothing is recorded as approved in `docs/00-DECISIONS.md`.
- Evidence and every failure by name: `.superpowers/sdd/2026-11-01-admin-roles/final-fix-report.md`. CI's new `e2e (alone)` entry has not run on GitHub.
- Open for the owner: `payout-resume` and `bachs/account-recovery` stay one-person with audit, listed in the runbook.

# Current handoff — merge compact tip card with dev (2 November 2026)

- Branch/worktree: `feat/compact-tip-card`. Existing PR #96; merged current `dev` after resolving the continuity-document conflicts. The merge commit is ready for publication.
- Built: shorter card, keys with exact amounts and no lone key (`keyLayout`), full-width Other field, one disclosure, one trust line, partner wording moved to the page foot, celebration in the identity column with a tick box, closest-to-₦2,000 preselect, sticky only while the panel fits the window. Rulings are in `docs/design/DECISION-LOG.md`, 2 Nov.
- Tests: `tests/e2e/tip-card.spec.ts` (stand-in API, browser calls answered in the test) and `tests/e2e/moments.spec.ts` (real stack, paid tip counted).
- The Linux profile baselines are present. PR head `49673cd` passed CI before this merge; validation for the merged commit is pending. Next: publish the merge commit and check its CI on the existing PR.

# Current handoff — takeover freeze, second report (2 November 2026)

- Branch/worktree: `fix/takeover-freeze-second-report` / `.worktrees/freeze-fix`, from `origin/dev`. Pushed; PR to dev open. No migration.
- `freezeWithdrawals` now reads the hold's issue status under the profile lock. Closed: new issue, new hold, old row ended, `withdrawals.freeze_reopened` audited. Every new issue queues `withdrawals.freeze_opened`, which the worker posts to the alert route with ids only.
- Verified results, untested areas and the read-only production queries are in `.worktrees/freeze-fix-report.md`. Nothing ran against staging or production.

# Current handoff — home page LCP, second pass (2 November 2026)

- Branch/worktree: `fix/home-lcp-2` / `.worktrees/home-lcp-2`, from `origin/dev`, committed, not pushed. Web-only change: `apps/web/src/app/page.tsx` (`sizes`) and `apps/web/next.config.ts` (`images.deviceSizes`). No payments code touched.
- Local (production build, 412 px, DPR 2.625, 150 ms / 1.6 Mbps / 4x CPU, 9 fresh contexts): home LCP median 1484 ms before, 1124 ms after; for-creators 1496 before, 1492 after; CLS 0 throughout.
- Tried and dropped, no gain: no font preload (1128 to 1112 ms, and a visible swap), lazy-loading the demo form (no change; its chunk still loads).
- Still open: the CI trace's HTML wait (1197 ms) on a cache HIT. Requests that skip `proxy.ts` (`/_next/image`) waited about 15 ms plus the emulated 150 ms, while `/` passes through it. The Proxy also carries the production launch gate, so it was not changed. Measure a preview deployment with `/` excluded from the matcher before deciding.

# Current handoff — live payments, Task 12: fence removed, nothing activated (1 November 2026)

- Branch/worktree: `feat/live-payments-payouts` / `.worktrees/live-payouts`, not pushed. Migrations `0058_live_payment_switches`, `0059_account_takeover_hold`.
- **Nothing is live.** The code fence is gone, so `PAYMENTS_LIVE_ENABLED=true` now starts on a production copy with `bachs-live` and every setting it needs. Every example, compose default and doc keeps `false`, and production keeps `false`. Activation is the owner's: `docs/runbooks/live-activation.md`. D-02 to D-07 stay open, and the acceptance in `docs/00-DECISIONS.md` is a blank template.
- **Built:** the API records each change at boot (`recordLiveSwitch`) and Overview shows it; the deploy stops before changing anything if payments are on without an https `ALERT_WEBHOOK_URL`; `--expect-live` on the release check; the setup sweep has a run lock, reads at most 100 pending banks per run at random, and stops on three 429s in a row; a staff takeover freeze on Pages.
- **Not done, needs a push and deploy:** every sandbox check in the runbook's section 2, including a sandbox payout end to end and the worker's jobs on a real provider. No payout id exists yet.
- **Tests:** `tests/integration/live-stack.test.mjs` starts the real API and worker as production with `bachs-live`, with Bachs a local stand-in (`no-real-provider.mjs`). The 12 backup entries can't run without `tipme-postgres-1`; they must pass in CI on these migrations before the PR merges.
- **Added in review:** `LIVE_CHECKOUT_HANDLES` (blank is nobody, `*` everyone; the server enforces it, and other pages show the closed state); a database-held withdrawals switch on the Overview (migration `0060_withdrawals_switch`); strict preflight comparing the env file with the deploy's expected state.
- **Owner, 1 Nov:** kept the takeover freeze (built first, confirmed after) and asked for the withdrawals switch. Neither is legal or provider approval; D-06 stays open.
- **Owner, 1 Nov:** D-02, D-03, D-04, D-06 and D-07 don't block launch; they stay OPEN as follow-ups, not approved. Technical checks stay blocking. The `AGENTS.md` hard stop on an approving ADR is unchanged and still a runbook blocker: the owner must resolve it.
- **Rollback note:** a version from before this work refuses `PAYMENTS_LIVE_ENABLED=true` at startup; switch off first. The runbook's rollback section lists the same for the limited stage, freeze and switch.
- Next: the owner's review and PR. The PR must say that activation stays an owner act.

# Current handoff — production release-check LCP (1 November 2026)

- Branch/worktree: `fix/home-lcp` / `.worktrees/home-lcp`, based on `origin/main` at `26c324e`; four code/test files plus these continuity notes are uncommitted.
- GitHub Actions run `41289039816` successfully shipped commit `26c324e` in its final relevant deploy job, then measured `/` at 2936 ms in the throttled release check (budget 2000 ms). In that check, 2 tests passed and the preview-only test skipped; other recorded deploy attempts failed at `Ship and deploy`. This coding task did not initiate a deployment.
- Root cause addressed: Sentry's browser SDK was statically imported by both `instrumentation-client.ts` and the root `global-error.tsx`, putting it in the initial client bundle. Both now use a deferred loader; early browser and fatal-boundary exceptions queue up to 10 and replay after successful initialization. Failure emits a fixed warning without logging import details.
- Evidence: web production build with dummy `NEXT_PUBLIC_SENTRY_DSN` passed; generated Sentry SDK chunk (477,910 bytes raw) is separate from all 13 initial homepage scripts. Exact throttling probe: five cold-context samples 932, 872, 880, 880, 880 ms (median 880 ms). Focused test 4/4; full web tests 90/90; web lint, typecheck and Prettier passed; `git diff --check` passed.
- No push, PR, commit, production deployment, or live payment action. `origin/dev` is at `25eca34`, one commit behind the `origin/main` base `26c324e`; check the desired branch direction before proposing a PR.
- Next: review the final diff, move the fix onto the intended dev-based branch if required, then run the production read-only release check only after owner-approved merge/deployment. Keep the 2000 ms budget and payments-off gate unchanged.

# Current handoff — staging workflow cannot call reusable CI (1 November 2026)

- **Correction (1 Nov):** #75/#76 granted only `statuses: read`, and staging run `41275075923` still had a startup failure on `main` with them. `record-tested-tree` in `ci.yml` requests `statuses: write`, and GitHub validates every job of a called workflow, even skipped ones. The caller now grants `statuses: write`, and `scripts/workflow-contracts.test.mjs` checks every CI job, not only `changes`. It takes effect only once on `main`, because `workflow_run` uses `main`'s file.
- Branch/worktree: `chore/sync-main-into-dev-after-75` / `.worktrees/sync-main-dev`, based on `origin/dev` commit `c92bb38` and merging `origin/main` commit `6b8db24`.
- Root cause: `.github/workflows/ci.yml` gives its `changes` job `statuses: read` so it can inspect tested-tree statuses. `.github/workflows/deploy-staging.yml` calls that workflow but omitted `statuses: read`; GitHub rejects a called workflow that requests more permission than its caller grants. Staging therefore had a startup failure before any job or deployment ran.
- Minimal fix: add `statuses: read` to the staging `checks` caller job. The regression test compares requested and granted permission levels and was observed failing with `[['statuses', 'read']]` before the fix, then passing.
- Fresh verification after building the isolated worktree: `pnpm build` passed 10/10 tasks; `pnpm test` passed 154/154 script tests and 20/20 Turbo tasks; `pnpm lint` and `pnpm typecheck` passed 17/17 tasks each; `pnpm format:check` and `git diff --check` passed. The initial sandboxed test attempt failed from missing build artifacts and denied localhost binds, not assertions in the change; the correctly prepared rerun passed.
- Production is not independently broken: its staging-pass gate correctly refused the untested tree. PR #75 put the fix on `main`; PR #76 put it on `dev`; this sync reunifies their history. Run staging for the target commit and require a successful full release check before production. Do not use `override_reason` for this workflow defect.
- Next exact step: merge this history-sync PR into `dev`, then open the normal `dev → main` PR and run staging. No real payment, staging/production deployment, environment mutation or secret access was performed during diagnosis.

# Current handoff — production infrastructure (31 October 2026)

Branch `feat/production-infra` (worktree `.worktrees/production-infra`), from `8b2db32`, not pushed. Plan: `docs/superpowers/plans/2026-10-31-production-infrastructure.md`; spec: `docs/superpowers/specs/2026-10-31-production-launch-design.md`.

- **Built (Tasks 1–8, reviewed):** production config refusals; the API drain on SIGTERM; one edge Caddy (`deploy/edge`) for both environments; `deploy/compose.production.yml` on Aiven (blue/green ×3, two workers, Redis); `deploy-production.sh` / `rollback-production.sh`; staging's full pass recorded by file tree and the production gate; the hand-run `deploy-production` workflow (ships the edge first); `watch-production` every 5 minutes.
- **Task 9:** `docs/runbooks/production.md` (server, GitHub settings, edge, Aiven, restore drill, uptime ping, deploy/rollback/override, launch day) and `scripts/rehearse-production.sh` with `deploy/local/compose.production-rehearsal.yml` and `tests/load/no-downtime.k6.js`.
- **No-downtime rehearsal: passed** (runbook §8, run 3): 0 of 1,800 served reads failed across a deploy and a rollback under 30 reads/s; readiness answered `503 draining` 9 times, by design. One copy per colour locally (six crashed the laptop's Docker VM). **Not done:** the run on `8b2db32` showing drops without the drain (needs two more image builds).
- **Production-mode boot is not proven anywhere:** production refuses every payment provider until the payments plan adds `bachs-live`. The rehearsal runs in password-protected preview; launch day step 2 is the first production-mode boot.
- **Owner actions:** runbook §1–§6 (`tipme-prod` user and key, the `production` environment and its settings, the edge move and `/srv/tipme-edge` ownership, Aiven and Q8, the restore drill, the uptime ping), DNS for `api.usetipme.xyz`, one `_dmarc` record.
- **Next:** the live-payments plan (`docs/superpowers/plans/2026-10-31-live-payments.md`). Its Task 1 must turn the two "production base reports only PAYMENT_PROVIDER" config tests (API and worker) into clean loads.

# Current handoff — mail platform, staging backups and the live pilot (31 October 2026)

Read this first. It is written for an agent taking over with no memory of the previous session. Its state was checked at about 05:00 UTC on 31 October 2026.

## Hold clock skew (2 November 2026)

`fix/hold-clock-skew`: release and Resume use `clock_timestamp()`; mark-failed's wait for a never-tried payout goes by the database. Verified: see `.worktrees/hold-clock-report.md`. Not done: nothing run against production or staging, nothing pushed. The wait for a payout with a start mark still compares two app times, which is sound only while the API and worker share a host.

## Ground rules that still apply

- Read `AGENTS.md`, the nearest scoped `AGENTS.md`, `docs/00-DECISIONS.md` and `docs/09-AGENT-PROMPT-PLAYBOOK.md`. Real money stays gated (`PAYMENTS_LIVE_ENABLED=false`) until the owner explicitly activates the live pilot (see §4).
- **Merging is the owner's.** Open PRs into `dev`. The owner merges them (`pnpm pr:merge <n>`, or GitHub). The agent's merge attempts were blocked as "merge without review".
- **Never print secrets.** Check settings by name only (`grep -c '^NAME=.\+'`). Values the owner pastes into chat must not be repeated.
- **Report command evidence:** the command and its pass/fail counts. Say plainly when a test wasn't watched failing first, or wasn't run.
- **Workflow files live on two branches.** Automatic staging deploys run `.github/workflows/deploy-staging.yml` **from `main`** (a `workflow_run` trigger) while checking out `dev`. A workflow change must land on both branches, or `dev` merged into `main`. This caused #54 and #56/#57.

## 1. Where things stand

**Merged into `dev`, all CI-green:**

- #45–#52: the mail platform, Tasks 1–24. #51 landed #46–#50, which had been merged into stacked branches by mistake.
- #53: the release check signs in by email.
- #57: the deploy workflow permission.
- #58: optional single sender address.
- #59: the #52 review fixes.
- #60: the WAL retention coordinator.

**On `main`:** `dev` merged as #55, plus #54 (workflow email setting and `.gitleaksignore`) and #56 (permission fix).

**No PRs are open.** This handoff's PR is the only new one.

**Staging** (`https://staging.usetipme.xyz`, API `https://api.staging.usetipme.xyz`):

- Running `90826c1` (#59). The deploy of #60 (`de92259`) started at 05:00 UTC; check `GET /health/release`.
- Payments: Bachs **sandbox**.
- **Mail:**
  - ZeptoMail's three settings are set in `/srv/tipme/staging.env`.
  - Sending is temporarily from `MAIL_FROM_ADDRESS=staging@usetipme.xyz`, because `staging-mail.usetipme.xyz` isn't verified in ZeptoMail yet. `MAIL_FROM_DOMAIN=usetipme.xyz`.
  - The owner reports email works. Confirm ZeptoMail is the **active** provider in Ops → Providers; the worker logs show `mock` or `zeptomail` per send.
- **Disk:** 38 GB of 48 GB used (79%). The WAL archive is about 27 GB (§2).
- **Production:** not built yet.
  - Its database will be on **Aiven** (managed; Aiven does its backups and point-in-time recovery).
  - Its API, worker, Redis and Caddy will run **on the same server as staging**, as a separate Compose project.
  - `usetipme.xyz` currently serves the web app from Vercel. `api.usetipme.xyz` doesn't exist.

**Server access:**

- `ssh tipme` (user `deploy`).
- `/srv/tipme/live/scripts/compose.sh <compose args>` runs Compose for the running version.
- Env file: `/srv/tipme/staging.env`, mode 600. Several backups of it sit beside it: `staging.env.bak-*`.
- The agent's edits to that file were sometimes blocked by the permission system. When that happens, give the owner the exact line instead.

## 2. Next, in priority order

### A. Staging backups: make them light, then let retention prune

**Owner direction (31 Oct):** "Staging should not be that serious with data/db management."

**Why it matters:**

- The WAL archive is 27 GB. `archive_timeout=300` writes a 16 MB segment every 5 minutes, idle or not (about 4.6 GB a day).
- Old pruning counted `.backup` markers, and an orphan marker kept WAL back to 25 October.
- Production will share this disk.

**What #60 built:**

- A `retention` service (`deploy/retention-loop.sh` runs `packages/database/src/scripts/backup-retention.ts`), dry run by default.
- `archive-wal.sh` now only copies. The old marker rule survives as `WAL_LEGACY_PRUNE=on`, which stops the disk filling during the dry run.
- Base backups are labelled with their own file name.
- Runs are recorded in `backup_retention_runs`, and drills in `recovery_drills`.
- `/health/backups` gained `retention`, and the watcher alerts on it.
- The runbook (`docs/runbooks/backup-and-restore.md` → "Backup retention") has the switch-to-apply checklist and the undo.

**To do:**

1. **Confirm #60 is deployed and the coordinator runs.**
   - `compose.sh logs --no-log-prefix --tail 400 retention`, or one run now: `compose.sh run --rm retention node packages/database/dist/scripts/backup-retention.js`.
   - `/health/backups` should show `retention` with `mode: dry-run`.
   - The retention container runs as root with only `DAC_OVERRIDE`, because the WAL files are `postgres`-owned with mode 600. If it can't read or delete them, look there first.
2. **Lighten staging,** per the owner's direction. Propose these to the owner as one small PR; the compose defaults are in `deploy/compose.staging.yml`:
   - `archive_timeout` from 300 to 1800, or turn off WAL archiving and base backups on staging altogether and keep only the nightly logical dumps. Either cuts WAL by 6× or more.
   - `RETENTION_KEEP_DAYS=1`, `RETENTION_MIN_KEEP=1`, `RETENTION_DRILL_MAX_AGE_DAYS=30`.
   - Optionally, compressed archived WAL. That changes the archive format and needs the restore command to decompress.
3. **Post the dry-run report the owner asked for:**
   - the inventory;
   - the verified recovery boundary;
   - the candidates, with sizes and reasons;
   - the space it would free;
   - the rollback plan;
   - the conditions for apply.

   Expect the orphan marker `000000010000000000000006.00000028.backup` (25 Oct 00:47; its file `tipme-base-20261025T004754Z-…` was pruned) to appear as a candidate.

4. **Switch to apply, following the runbook:**
   1. Run `/srv/tipme/live/scripts/pitr-drill.sh`. It records a pass.
   2. Set `RETENTION_MODE=apply`, `WAL_LEGACY_PRUNE=off` and `BASE_BACKUP_RETAIN=0`.
   3. Redeploy.
   4. Watch the next run.

   Never delete WAL by hand, never touch `pg_wal`, and never delete the `pgdata` volume.

### B. Release check: enrol the staff account by email (owner action, half done)

- `RELEASE_OPS_EMAIL=release@release-check.usetipme.xyz` is set as a GitHub `staging` secret. `RELEASE_OPS_TOTP_SECRET` still belongs to the old phone account. Until it's replaced, every deploy's full release check fails at staff sign-in (the deploy itself still ships).
- **Steps on the server.** No Node on the host: everything runs in the app image.

```sh
# 1. Grant the role; it prints a 10-character code, valid 30 minutes.
/srv/tipme/live/scripts/compose.sh run --rm -e TIPME_CONFIRM_DATABASE=tipme migrate \
  node packages/database/dist/scripts/grant-owner.js --email release@release-check.usetipme.xyz --role release_check
# 2. Get the email version of the enrol script onto the server. It isn't in the image; it is in dev since #53.
#    From a checkout: git show origin/dev:scripts/release-enrol.mjs | ssh tipme 'cat > /tmp/release-enrol.mjs'
# 3. Enrol through the internal network (the container can't reach the public address).
export RELEASE_PREVIEW_PASSWORD="$(grep '^PREVIEW_PASSWORD=' /srv/tipme/staging.env | cut -d= -f2-)"
export RELEASE_CHECK_TOKEN="$(grep '^RELEASE_CHECK_TOKEN=' /srv/tipme/staging.env | cut -d= -f2-)"
/srv/tipme/live/scripts/compose.sh run --rm --no-deps \
  -v /tmp/release-enrol.mjs:/repo/scripts/release-enrol.mjs:ro \
  -e RELEASE_PREVIEW_PASSWORD -e RELEASE_CHECK_TOKEN \
  migrate node scripts/release-enrol.mjs \
    --web https://staging.usetipme.xyz --api http://api:4000 \
    --email release@release-check.usetipme.xyz --code <CODE FROM STEP 1>
# 4. Put the printed secret in the GitHub staging secret RELEASE_OPS_TOTP_SECRET.
#    Delete RELEASE_OPS_PHONE. Then: rm /tmp/release-enrol.mjs; unset both variables.
```

- The owner's last attempts got as far as signing in. They failed only because they passed the example code `ABCDE23456` instead of running step 1.

### C. Mail: finish setup and the last two plan tasks

1. **ZeptoMail domain.**
   - Verify `staging-mail.usetipme.xyz` in the ZeptoMail agent: a DKIM TXT record and a bounce CNAME, set in Cloudflare by the owner, DNS only.
   - Then empty `MAIL_FROM_ADDRESS` and set `MAIL_FROM_DOMAIN=staging-mail.usetipme.xyz`. Each kind of email then has its own sender: `security@`, `notifications@`, `payments@`, `reports@`, `hello@`, `legal@`, `system@`.
   - ZeptoMail error **SM_111** means the sender's domain isn't verified in that agent.
2. **ZeptoMail webhook.**
   - URL: `https://api.staging.usetipme.xyz/v1/webhooks/mail/zeptomail`. It returns 401 unsigned, which is correct.
   - The event JSON shape was **inferred from ZeptoMail's docs**, with no real sample (ledger: Task 6 ruling). After real sends, check Ops → Email shows delivered, bounced and opened. If not, capture a real event and fix the parser in `packages/mail/src/zeptomail/webhook.ts`.
3. **DMARC.** `_dmarc.usetipme.xyz` still has **two** TXT records, which is invalid. The owner was given one merged record to keep: `v=DMARC1; p=none; rua=mailto:4bd6543375d141cb9886044475c5bb66@dmarc-reports.cloudflare.net,mailto:dmarc@usetipme.xyz; fo=1`.
4. **Task 25** of `docs/superpowers/plans/2026-10-30-mail-platform.md`: the onboarding series (days 1, 3 and 7), the payment-setup reminder, and policy notices with an ops broadcast.
   - The brief is in the plan.
   - The "guides and suggestions" switch (Task 24) controls nothing until Task 25 ships.
   - New email types must name a `sender`, which the registry test enforces.
5. **Task 26:** ADR-0017, `docs/runbooks/mail.md`, the D-11 note, the ADR-0003 addendum, the privacy and processor docs, the register entry for `@aws-sdk/client-sesv2`, and a **TODO for phone codes** (the owner's request).
6. **Final steps for the plan:**
   1. a whole-branch review by a fresh reviewer;
   2. a final message listing every ruling and deferred minor (both in `docs/superpowers/plans/2026-10-30-mail-platform-ledger.md`);
   3. then finishing-a-development-branch.

   The working ledger is `.superpowers/sdd/2026-10-30-mail-platform/progress.md` in the `.worktrees/mail-platform` worktree; that worktree is detached at `ce48cb7`.

7. **Owner decisions still open from the mail work:**
   - Per-address code limits let anyone delay someone's sign-in code for up to an hour. Accept it, or rate-limit per IP?
   - Whether changing the sign-in email should also need a code sent to the old address.
   - Confirm the "like-for-like" period comparisons in the email console.
   - Phone sign-in and link routes stay open only while the active mail provider is mock. Make sure that is so in production.

### D. Live pilot (real tips and payouts through Bachs live)

- The design is `docs/superpowers/specs/2026-10-31-live-pilot-design.md`. **It isn't approved yet.**
- **Answered by the owner:**
  - Bachs live Connect is active.
  - Anyone can sign up (no invitations); a pilot notice replaces terms.
  - Withdrawals happen only in TipMe's own screens, whenever the recipient likes.
  - TipMe pays all fees.
  - Reserve alert below ₦1,000.
  - Production database on Aiven, on the same server.
- **Still open:**
  - Q2 (ask Bachs): can a connected account's payout fee be billed to the platform? If not, how does TipMe make the recipient whole? The docs say the fee is charged on top, from the paying account; no platform option is documented.
  - Q3 (ask Bachs): can recipients move money themselves, or is there an automatic payout schedule?
  - Q4: is written confirmation from Bachs required?
  - Q5: may the owner alone settle money issues, with an audit trail?
  - Q6: will the owner pre-fund the reserve?
- **Next:** get answers, have the owner approve the design, then `superpowers:writing-plans`.
- Relevant Bachs documentation:
  - Payouts (`POST /v1/payouts` with `X-Account-Id`, fee on top, `payout.paid` / `payout.failed`)
  - Going live (`https://api.bachs.io`, `sk_live_`, a new webhook endpoint and secret, accounts recreated in live, capabilities start `restricted`)
  - Balances (`GET /v1/balances`)
  - Requirements (NIN or ID document; a `bank_account` destination)

### E. Approved designs with no plan yet

- `docs/superpowers/specs/2026-10-30-payment-provider-switching-design.md`: a switch moves everyone, per-account overrides, and a staged "switching in progress".
- `docs/superpowers/specs/2026-10-30-ops-account-overview-design.md`: growth figures for staff and recipients, username change count, each user's emails on their admin page.

### F. Smaller items

- **The `trace-flow` integration test fails locally** with "no Redis spans", **on plain `dev` too**. It probably comes from the local test Redis (`redis:7-alpine`, recreated 31 Oct). Check CI before assuming a code bug.
- **Rotate secrets the owner pasted into chat:**
  - the staging preview password and the release check token, in `staging.env` and the GitHub secrets together;
  - and the ZeptoMail values, if they were pasted.
- **Owner actions left from earlier:**
  - reply to AWS SES case 179320356100126 (production access was **denied**; SES stays in sandbox);
  - create an IAM send-only key if SES is wanted;
  - set an off-site backup bucket (`BACKUP_RCLONE_REMOTE`; none is configured);
  - set Vercel production environment variables when production exists;
  - rotate the Bachs webhook secret.
- **Old worktrees** under `.worktrees/`, about 20 of them, belong to finished work. Don't delete any without the owner's say; some may hold unpushed work.

## 3. Local testing on this Mac

- **Unit tests:** `pnpm -s --filter <pkg> test`; root scripts with `node --test scripts/<file>.test.mjs`. **Build first:** tests import `dist/`, so run `pnpm -s turbo run build`, and rebuild after switching branches.
- **Integration tests** need a throwaway Postgres and Redis. The agent used containers `tipme-mailtest-pg` (`postgres:16-alpine`, user, password and database `tipme_local` / `tipme_local_password` / `tipme_local`, port 127.0.0.1:5434) and `tipme-mailtest-redis` (`redis:7-alpine`, port 6380). Recreate them if they're gone (`docker run -d --rm …`). Never touch `tipme-postgres-1` or `tipme-redis-1`, which are the owner's local stack, or the `tipme-staging-*` containers.

```sh
B=$(grep -o "postgres://tipme_local:[^']*" packages/database/src/test-support.ts | head -1)
DATABASE_URL="${B/127.0.0.1:5432/127.0.0.1:5434}" REDIS_URL=redis://127.0.0.1:6380 TEST_CONCURRENCY=4 \
  node scripts/test-integration.mjs                       # the whole suite
DATABASE_URL="${B/127.0.0.1:5432/127.0.0.1:5434}" REDIS_URL=redis://127.0.0.1:6380 \
  node --test --test-concurrency=1 <files>                 # one or a few files
```

- **12 backup tests always fail on macOS** (Docker can't reach 127.0.0.1 there). They pass on CI.
- Under load, a handful of API tests are flaky (unsubscribe, readiness, handle rename). Run them alone before concluding anything.
- **e2e can't run locally:** port 4100 is held by another session's stack. CI is the evidence. Say so in the PR.
- **Before pushing:**
  - the pre-push hook runs the checks;
  - `pnpm -s api:openapi` must leave no diff;
  - `pnpm -s docs:generate` regenerates the docs the route-review test compares;
  - `scripts/deploy-scripts.test.mjs` requires every setting a service reads to be passed in `deploy/compose.staging.yml`.

## 4. What production needs before the pilot (summary of the 31 Oct checklist)

- **Code:**
  - a Bachs live adapter (`bachs-live`, live base URL and key, live webhook secret);
  - payouts through the provider;
  - the "Get paid" bank setup;
  - the pilot notice;
  - a reserve balance alert.
- **Infrastructure:**
  - `deploy/compose.production.yml` (Aiven connection URL; its own Redis, Caddy and network on the same host);
  - a manual `deploy-production` workflow from `main`;
  - Sentry for production;
  - `ALERT_WEBHOOK_URL` alerts (it is unset on staging);
  - the ZeptoMail production agent with `mail.usetipme.xyz` verified;
  - Vercel production environment variables;
  - fresh secrets.
- **The activation switch:** production starts with `PAYMENTS_LIVE_ENABLED=false`. The owner switches it on only after the conditions in the design's §6.8.

# Current handoff — PR #24 payer-total E2E correction (27 October 2026)

- Branch/worktree: `feat/provider-integrations-bachs` at
  `.worktrees/provider-integrations-bachs`; PR #24 is open and ready against
  `dev`.
- CI run `40500650198` passed static, security and integration. E2E had 17
  failures with one root cause: tests still required the intentionally removed
  “recipient receives … after fees” sentence before continuing through a tip.
- Updated only the browser-test contract: the shared helper and direct specs
  wait for the concise server-quoted “You pay …” total. The pricing test still
  verifies exact 8% and fee-free platform/net amounts from the quote response,
  without exposing them in the supporter UI.
- Passed after the correction: `pnpm typecheck` (15/15), `pnpm lint` (15/15),
  `pnpm test` (55/55 root; 18/18 workspace tasks), Playwright discovery (88
  tests), targeted Prettier and `git diff --check`.
- Full local E2E did not run: port 4100 is owned by the active
  `.worktrees/physical-interface` API and was not stopped. An earlier attempt
  found shared `tipme_test` partially migrated; it was not reset or modified.
  A disposable PostgreSQL instance initialized correctly, but Playwright still
  requires the occupied fixed API port. Next exact step: commit/push these test
  corrections, then require the clean PR E2E runner to pass before merge.

# Previous handoff — recipient onboarding, business page and tip purpose (27 October 2026)

- Branch: `feat/recipient-onboarding-and-tip-purpose`, based on current `origin/dev`. PR #21 was already merged; these follow-up changes are separate.
- Scope includes homepage/dashboard recipient onboarding, business coming-soon and mailto interest form, navbar and test-mode copy, optional structured tip purpose end-to-end, and the centred `/for-businesses` layout.
- The new optional purpose has contract validation, a database CHECK constraint, and a nullable `tips.purpose` column via `0039_tip_purpose`. The Bachs branch has since been rebased onto this merge and now follows it with `0040_bachs_sandbox_recovery`; the migration-number collision is resolved.
- PR CI run `40424132431` exposed a stale OpenAPI document, two stale onboarding assertions, and four visual mismatches. Follow-up commit `94ac1ab` fixed the document and assertions, and added failure-only PNG artifacts (3-day retention). CI run `40426539167` passed integration, security, static, Vercel, dashboard and welcome checks; only the four desktop/mobile visual snapshots failed.
- Reviewed CI expected/actual/diff images at desktop and mobile. The changes are intentional: optional purpose selector and approved navigation/footer/test-mode copy. The profile remains readable with no apparent overlap. Updated all eight Darwin/Linux snapshots; Darwin visual specs pass 4/4 using a temporary config against the built PR web app. Linux baselines match reviewed actuals from CI.
- Verified in this worktree: `pnpm build` (9/9), `pnpm api:openapi --check`, targeted Prettier, `git diff --check`, Playwright discovery (4 dashboard/welcome tests), and focused visual Playwright (4/4). Full local E2E was not run because port 4100 belongs to the active `.worktrees/physical-interface` API; it was left untouched. The local visual run did not reset or write to a database.
- Earlier checks also passed: `pnpm test` (54 root tests; all 18 package tasks), `pnpm typecheck` (15/15), `pnpm lint` (15/15), `pnpm build` (9/9), and `pnpm format:check`. Browser review of `/for-businesses` showed a centred desktop layout and no horizontal overflow at 400px.
- CI run `40431576309` passed after the code/baseline updates; final-head run `40432964292` also passed E2E, integration, static, security, and Vercel. PR #23 was subsequently merged into `dev` at `da0c62a`; its preview was deployed, with no production deployment or real payment.
- Next: product-owner review. Before merging with Bachs, resolve the `0039` migration collision and regenerate the journal/snapshot as needed. Keep the separate Bachs and physical-interface worktrees untouched.

# Current handoff — Bachs sandbox integration safety and routing (26 October 2026)

- Dedicated implementation worktree: `.worktrees/provider-integrations-bachs`,
  branch `feat/provider-integrations-bachs`, rebased onto `origin/dev` commit
  `da0c62a`. The rebase completed without remaining conflicts. Commits
  `0084177` and `788bd28` contain the funds-flow ADR and integration. Draft
  PR #24 is open against `dev`; the branch is published.
- The Bachs typed REST adapter, account persistence/onboarding API, one-shot
  checkout-start claim, durable unknown states, raw-body signature verification,
  scoped event correlation, fee-attribution gate, and audited staff recovery
  workflows are implemented. The API provider/event and database transition
  rules keep webhook/redirect evidence from marking a tip paid without
  authoritative verification.
- Reconciliation, expiry and staff re-check resolve historical providers by
  each persisted attempt/payout provider; focused database coverage exercises
  both mock and Bachs attempts. Bachs payout operations are explicitly
  unsupported.
- Checkout recovery accepts only a dashboard-found checkout on the matching
  open issue, verifies it using the persisted connected account and exact quote
  amount/currency, and leaves not-found/mismatch unlinked and `UNKNOWN`.
  Account recovery requires the recipient's verified email and explicit
  dashboard attestation, fetches provider status, then stores the mapping and
  resolves the issue transactionally. Payouts stay disabled.
- **Bachs sandbox is now selectable, user-approved, non-production only**:
  `PAYMENT_PROVIDER=bachs-sandbox` is accepted in `NODE_ENV=test` and
  password-protected preview (`DEPLOYMENT_MODE=preview`), never plain
  production. It requires an `sk_sandbox_` key and webhook secret;
  `PAYMENTS_LIVE_ENABLED` stays literal `false`. The checkout provider routes
  new attempts to Bachs; the worker no longer rejects it. UI: dashboard
  settings has a "Test payments" onboarding card (status, setup, continue,
  return re-sync); the tip form maps `PAYMENT_ACCOUNT_REQUIRED`,
  `PROVIDER_OUTCOME_UNKNOWN`, `DEPENDENCY_UNAVAILABLE`; labels say "Test
  payments". No provider checkout has been exercised end to end; a local
  profile-only browser smoke did not submit a checkout.
- Product-owner UI follow-up (27 October): the public tip quote displays only
  the exact payer total; fee breakdown, recipient net, and policy-version copy
  are removed without changing quote or payment calculations. This conflicts
  with PRD v1.1's fee-treatment disclosure requirement; revisit before enabling
  real payments.
- Verified the UI change with `pnpm --filter @tipme/web test` (55/55),
  `pnpm --filter @tipme/web lint`, `pnpm --filter @tipme/web build`,
  `pnpm typecheck` (15/15), targeted ESLint/Prettier, and `git diff --check`.
  Local browser smoke on Ada's profile selected NGN 5,000 and showed only
  “You pay NGN 5,000.00”; no checkout was submitted. E2E was not run because
  its global setup resets `tipme_test`.
- Migration `0040_bachs_sandbox_recovery` follows merged `0039_tip_purpose`.
  It combines the Bachs schema and issue-kind updates and preserves the custom
  status-transition function. The superseded `0039_bachs_sandbox_payment_accounts`
  and `0040_gorgeous_beast` migrations were removed; Drizzle generation reports
  no schema changes.
- Staging Compose forwards Bachs credentials to both API and worker and now
  forwards `RELEASE_KIND` to the worker. Staging env/runbook and ADR status
  match the test/preview-only provider gate. The Bachs webhook is documented
  as provider-signature protected in OpenAPI/access-control docs, with a
  regression test.
- Bachs cannot find checkout creation by TipMe's operation reference. Ambiguous
  writes stay `UNKNOWN` and are never retried. Platform-paid fee preference is
  not proof: connected-account, unknown or missing fee evidence stays pending.
  Dashboard settings includes recipient-facing sandbox setup guidance; payouts
  remain disabled.
- At implementation/CI time no Bachs credentials or provider requests were
  used; adapter tests used fake transport. See the later local sandbox
  validation below. D-01–D-07 and written provider/legal approval remain
  blockers. Live payments stay disabled.
- After the PR CI fixes, `pnpm build` (9/9), `pnpm typecheck` (15/15),
  `pnpm lint` (15/15), `pnpm format:check`, `pnpm test` (55 root tests and
  18/18 workspace tasks), CI-pinned Gitleaks (102 commits scanned, no leaks),
  and `git diff --check` passed. The two targeted integration files passed
  23/23 on a disposable local PostgreSQL container. The full integration suite
  was not run locally; no shared or staging database was reset.
- The database-dependent Bachs recovery API test now belongs to
  `tests/integration/`; the provider-reference test asserts mismatches are
  rejected without changing the saved reference. The synthetic historical
  key finding is ignored by its single Gitleaks fingerprint. All four
  Darwin/Linux profile baselines now say “Test payments”; focused visual
  Playwright passed 4/4. The Darwin run used a temporary config with read-only
  requests to the existing local API; Linux snapshots are the reviewed CI
  actuals.
- CI run `40452019057` passed static, security, integration and E2E on
  implementation commit `141f100`; the Vercel preview passed as well. PR #24
  remains open and draft.

## Local sandbox validation (27 October 2026)

- User-provided ignored `.env` and `apps/web/.env.local` were copied into this
  worktree with mode `0600`; local web uses port 3001 because 3000 was occupied.
  Secrets were not printed or tracked.
- `pnpm build`, `pnpm db:migrate`, and `pnpm db:seed` passed. The test used the
  existing shared local `tipme_local` database and Redis containers; no database
  reset occurred. Web is left running at `http://localhost:3001`, API at
  `http://localhost:4000`, and the worker is running.
- `/health` and `/@ada` returned HTTP 200. Recipient sign-in and mock email
  confirmation succeeded. Bachs sandbox recipient-account creation returned
  `ACTIVE` with charges enabled.
- Guest quote creation returned HTTP 201. A single Bachs checkout-start attempt
  returned HTTP 503 `PROVIDER_OUTCOME_UNKNOWN` (`BachsApiError`). Attempt
  `01a17c0b-8042-7715-9858-156eb54b83fb` is persisted as `UNKNOWN` with no
  provider reference; its tip is `AWAITING_PAYMENT`, and the worker created an
  open `payment_unresolved` issue. No card details or payment submission; no
  live payment, deployment, staging or production change.
- The provider HTTP status/code was not logged; root cause remains unresolved.
  Do not retry the attempt or create a new checkout until the Bachs sandbox
  dashboard and open issue are reviewed and the authoritative recovery flow is
  used. Bachs has no operation-reference lookup.
- No application source changes remain. Next exact step: inspect the open
  issue and corresponding Bachs sandbox dashboard record for this attempt;
  investigate the rejected checkout, resolve only with authoritative provider
  evidence, then resume checkout testing. Keep live payments disabled and PR
  #24 unmerged until then.

# Current handoff — PR #19 Linux visual baselines (26 October 2026)

- Linux screenshot baselines were generated directly on GitHub's Ubuntu runner in run `40261761860`; the four-image artifact was downloaded and visually inspected. The temporary workflow update step has been removed, restoring `pnpm test:e2e`.
- The locally generated container snapshots were replaced with the runner-generated versions. Existing Darwin screenshots and application/test logic remain unchanged.
- Standard CI passed on commit `41c787d`: E2E 5m19s, integration 6m57s, security, static, and Vercel checks all green. PR #19 is mergeable.
- No application source or test logic changed. Only the four Linux baselines and continuity records remain in the final PR diff.
- Next exact step: product-owner review and merge when authorized; no further code changes are pending.
- The initial local capture used isolated disposable PostgreSQL and Redis containers; the shared local test database was not touched.

# Branch publication — profile composition (26 October 2026)

- User selected `feat/profile-composition` and authorized publishing all current worktree changes. The separate `feat/physical-interface` worktree was not changed.
- Validation passed: `pnpm build` (9/9 tasks), `pnpm test` (all root script and package tests, 0 failures), `pnpm typecheck` (15/15 tasks), `pnpm lint`, `pnpm format:check`, and `git diff --check`.
- Two lint findings in the new staff-account pages and four Prettier findings were fixed before final build/lint/format verification. E2E and database integration suites were not run in this turn.
- The branch changes include theme/profile work, welcome flow, wordmark and short links, staff account/fee operations, and Drizzle migration 0029.

# Current handoff — Remaining screens (25 October 2026)

- Delivered (uncommitted, `feat/profile-composition`): `QuietScreen` for 404/unavailable/profile error plus new `app/error.tsx` and `app/global-error.tsx`; themed staging password page; recessed loading placeholders; staff charts fixed (text out of stretched SVGs); favicon from the wordmark heart. Staff pages all reviewed: axe clean, no overflow at 1440.
- Verified: web 36/36, UI 4/4, domain 25/25, governance 2/2, typecheck, lint (clean), Prettier, diff-check; e2e 57/58 with no baseline changes.
- The one e2e failure and earlier "flakes" are explained by the never-reset local `tipme_design`: Ada crossed the milestone reward, so her quote shows reduced fees (NGN 1,970.00 instead of 1,870.00), and the demo number hit the 3-codes-per-hour limit. The real suite resets its database; run full `pnpm test:e2e` on :3100/:4100 before merging.
- Next exact step: product-owner review, then commit in pieces.

# Current handoff — Master wordmark and /handle short links (25 October 2026)

- Delivered (uncommitted, `feat/profile-composition`): wordmark from the product owner's SVG (header, footer, share image; Nunito removed), `/handle` → 308 `/@handle` in `proxy.ts` via `shortLinkTarget`, 68 reserved handles, and a test that every single-word route/public folder is reserved.
- Verified: real HTTP checks (/ada, /Ada, ?src=qr → 308; pages and non-handles untouched); web unit 36/36, domain 25/25, UI 4/4, governance 2/2; typecheck, lint (now fully clean), Prettier, diff-check; e2e regression 53/54 with visual baselines re-accepted after inspection.
- The one failing e2e test (sign-out) is environmental: the API sends at most 3 sign-in codes per number per hour (silently), and repeated local runs on the never-reset `tipme_design` exhausted it for the demo number, so the helper read a stale code. A receipt test once stayed on "Loading your tip" right after a server restart and passed on rerun; not root-caused.
- Next exact step: before release, query the live database for existing handles that are now reserved; then commit in pieces.

# Current handoff — Theme rollout: remaining pages (25 October 2026)

- Delivered (uncommitted, `feat/profile-composition`): recover, verify-email, profile loading state, QR page and print view, weekly report, notification bell and toasts, staff area headings, empty state, dev inbox. Emails are plain text with no template: nothing to theme until a messaging provider is chosen (D-11).
- Verified on a clean production build: dashboard, notifications, shell, quality (axe and 320px reflow), welcome, checkout, accounts and hardening all pass (excluding the 4 tests wired to :4100/`tipme_test`). One checkout test timed out once right after a server restart, then passed 3 times. Design-system baseline re-accepted after inspection (empty-state title). Web unit 33/33, UI 4/4, governance 2/2, typecheck, lint (0 errors), Prettier, diff-check pass.
- A staff owner was granted on the local `tipme_design` database only, to review the staff pages.
- Next exact step: product-owner review; full `pnpm test:e2e` on :3100/:4100 once free; reconcile with the other agent's dashboard refactor; commit in pieces.

# Current handoff — Theme rollout slice 3: dashboard (25 October 2026)

- Delivered (uncommitted, `feat/profile-composition`): dashboard home recomposed (page card with "Finish setting up"), segmented navigation and filters, serif titles, black in-card actions, withdraw instrument, quieter tip proof, shared neutral notice restyled. Decisions in `docs/design/DECISION-LOG.md`.
- Verified on a clean production build (signed-in recipient with pretend tips): 58/62 of the regression set including dashboard, notifications and the first-day → tip → proof → withdrawal journey. The 4 failures are environmental: design-system baseline (re-accepted after inspection), `qr.spec` hardcodes `127.0.0.1:3100` in expected text, `reports.spec` posts to a hardcoded `:4100` (Codex's API; it failed there without effect). `moments.spec` was not run at all because it would create tips on :4100. Web unit 33/33, UI 4/4, governance 2/2, typecheck, lint (0 errors), Prettier, diff-check pass.
- Not visually reviewed: the weekly report page and QR print view (no report existed for the session).
- Next exact step: product-owner review; then run the full `pnpm test:e2e` on :3100/:4100 once free, and plan commits (font fix, profile, onboarding, public pages, dashboard). Another agent has an uncommitted dashboard refactor (`*-view.tsx` split) in the main checkout that will need reconciling.

# Current handoff — Theme rollout slice 2, part 2 (25 October 2026)

- Delivered (uncommitted, `feat/profile-composition`): header and footer redesigned, restrained purple button shadow (token and hover), receipt on theme, share-image text corrected ("No real payments"). Pretend checkout intentionally left neutral.
- Verified on a clean production build: 56/56 of the regression set (excluding the 4 tests wired to :4100/`tipme_test`); profile and design-system baselines re-accepted after inspection; web unit 33/33, UI 4/4, governance 2/2, typecheck, lint (0 errors), Prettier, diff-check pass.
- Next exact step: slice 3 — dashboard (home, tips, tip detail, withdraw, QR and print, reports, settings) with a gentle "finish setting up" card while the page is not live.

# Current handoff — Theme rollout slice 2, part 1 (25 October 2026)

- Delivered on `feat/profile-composition` (uncommitted): pages fill the screen; canvas background; public pages (home, how it works, for creators, about, legal, not found) on theme; `.tip-instrument` shared; stale copy corrected (about page needs product-owner review). Decisions in `docs/design/DECISION-LOG.md`.
- Verified on a clean production build: 56/56 of the regression set (excluding the 4 tests wired to :4100/`tipme_test`), design-system baselines re-accepted after inspection (canvas, label case), profile baselines unchanged; web unit 33/33, UI 4/4, governance 2/2, typecheck, lint (0 errors), Prettier, diff-check pass.
- Next exact step: slice 2 part 2 — tip status/receipt and the pretend checkout page; then slice 3 (dashboard).

# Current handoff — Theme rollout slice 1: shell and onboarding (25 October 2026)

- Same branch/worktree (`feat/profile-composition`), uncommitted, on top of the approved profile work. Design: `docs/superpowers/specs/2026-10-25-theme-rollout-design.md`; decisions in `docs/design/DECISION-LOG.md`.
- Delivered: themed header/footer (single "Create your page" action; guest actions hidden on dashboard routes via CSS), sign-up/sign-in as an editorial stage plus floating card with sign-up progress, handle step with live link preview and corrected copy (renames are possible; real host instead of `tipme.app`, also in Settings), and `/dashboard/welcome` (greeting, three skippable steps with live preview, server-confirmed go-live, share). Claiming a handle now lands on the welcome. Elevation roles promoted to UI tokens.
- Verified on a clean production build (:3300/:4300, `tipme_design`): welcome 3/3; accounts + hardening + welcome 8/10 (2 failures read Codex's :4100 API or `tipme_test` directly — environment; the cache-backstop test's UPDATE matched no rows there); shell + quality (axe, 320px reflow, nav) all pass; checkout 17/17 excluding the 2 DB-coupled tests; profile and design-system baselines re-accepted after inspection (header/footer change). Web unit 33/33, UI 4/4, governance 2/2, typecheck, lint (0 errors), Prettier, diff-check pass.
- Next exact step: product-owner review of slice 1; then slice 2 (public pages, tip status, pretend checkout). Run full `pnpm test:e2e` once :3100/:4100 are free. Never point DB-coupled e2e tests at another agent's database.

# Current handoff — Design Correction Directive 001 (25 October 2026)

- Branch/worktree: `feat/profile-composition` at `.worktrees/profile-composition`, from `bead3e5`. All work uncommitted. Do not mix with `.worktrees/physical-interface`, which holds another agent's uncommitted WIP.
- Isolated stack used for verification: DB `tipme_design` (local), API :4300, worker (queue prefix `design`), web production build :3300. Ports 3100/4100 belong to other agents, so `pnpm test:e2e` was NOT run; specs ran via a temporary config against :3300 (since deleted).
- Verified: web unit 33/33; UI 4/4; governance 2/2; web `tsc --noEmit` and `tsconfig.tools.json` pass; web lint 0 errors (pre-existing unused `Heart` warning); Prettier and `git diff --check` pass; production build passes. E2E (shell, checkout, quality incl. axe + 320px reflow, profile and design-system visual): 50 passed, 2 failed — `double tap` and `expired tip` read `tipme_test` directly so cannot see this stack's tips (environment, not product). Double-tap invariant checked on `tipme_design`: 36 intents, 36 distinct keys, 0 duplicates. Expired-tip path not verified here.
- Visual baselines re-accepted after inspection: profile (intentional recomposition) and design-system (font fix; old baseline was Times).
- Round 2: measured Concept A proportions, recessed keys, collapsed optional extras on the profile. Clean build: 48 passed, 2 expected DB-coupled failures; web unit 33/33; lint 0 errors; typecheck, Prettier, governance pass. Caution: Turbopack served stale CSS from `.next/cache` after edits; `rm -rf apps/web/.next` before a verification build.
- Untested: real `pnpm test:e2e` on :3100/:4100, forced-colors and 200% zoom by hand, screen-reader smoke, Linux CI baselines.
- Next exact step: product-owner review; then run full `pnpm test:e2e` once :3100/:4100 are free, and choose commit boundaries (font fix separately from profile recomposition).

# Current handoff — Physical Interface planning (25 October 2026)

- Isolated branch/worktree: `feat/physical-interface` at `/private/tmp/tipme-physical-interface`, based on `0ee4c3c`. The original `feat/slack-deployment-notifications` worktree remains untouched with its unrelated uncommitted audit remediations.
- Approved creative authority: the supplied board, synthesized as 60% physical material/control behavior, 30% editorial composition/typography, and 10% selective playful acknowledgement.
- Added a repository-owned design specification and ten-task implementation plan covering governance, semantic materials, primitives, typography/assets, specimen route, public profile, tipping panel, verified success, visual baselines, and verification.
- No production UI changed at this checkpoint.
- A fresh builder-readiness review was completed with no edits from the reviewer. Its six plan gaps were incorporated. Remaining external input: the original board image file must be added under `docs/design/reference/` before final fidelity approval.
- Baseline evidence: `pnpm build` succeeded with 9 tasks; `pnpm test` succeeded with 42/42 script tests and 17/17 Turbo tasks. Turbo replayed some shared-worktree cache logs; output artifacts were confirmed present in this worktree.
- Next exact step: obtain plan review and execution-method choice, then start Task 1 test-first. Preserve all payment-state and privacy behavior.

# Previous handoff — CI rename redirect assertion (22 October 2026)

# PR #18 — Staging Compose validation failure (25 October 2026)

- Branch `feat/staging-db-roles`, PR #18. CI now supplies test-only values for required staging secret interpolation while validating against the intentionally blank example env.
- Verified the same Compose `config --quiet` command locally, plus Prettier and `git diff --check`.
- Strict Compose requirements and real staging configuration remain unchanged; no deployment or real credentials used.
- Next exact step: verify PR #18 checks after the fix is pushed.

# CI rename redirect assertion — 22 October 2026

- Active branch: `feat/hardening`, based on `5e18764`. The primary `dev` worktree is untouched.
- Reproduced CI run `39768906443` locally: the rename succeeds, but the test reads the URL synchronously after `goto`, before the streamed redirect finishes. The trace shows successful requests to the renamed URL between repeated visits to the old URL.
- Changed only `tests/e2e/hardening.spec.ts`: use Playwright's retrying `toHaveURL` before retrying navigation, and assert `?src=qr` is preserved. Existing page-content and old-handle reservation assertions remain.
- Verification: original assertion failed locally; corrected rename test passed 5/5 repetitions. Targeted Prettier, ESLint and `tsc -p tsconfig.tools.json` passed. Full `pnpm test:e2e` passed: fresh build and 64/64 tests (56.5s), exit 0. `git diff --check` passed.
- No application, payment, migration, environment or deployment settings changed.
- Next exact step: push this narrow fix to `feat/hardening` and verify the new GitHub Actions run. Do not merge or change staging routing as part of this fix.

# Agent handoff — PR-003 takeover audit

**Audit date:** 18 October 2026. **Auditor:** takeover agent (previous agent hit its usage limit mid-PR-003).
**Labels:** VERIFIED = proven by a command or file read in this session. INFERRED = deduced from evidence (timestamps, plan, cache). UNKNOWN = not recoverable.

## 1. Project and branch

- Project: TipMe monorepo at `/Users/dev/Workspace/SynqHQ/Tipme` (pnpm 10.33.0 + Turbo; `apps/web` Next 16.4.2, `apps/api` NestJS, `apps/worker`, `packages/{ui,contracts,config}`). VERIFIED.
- **No Git repository** (`git status` → `fatal: not a git repository`). No branch, HEAD or commit history exists, so state was reconstructed from file modification times and docs. VERIFIED. Branch/PR creation is impossible without inventing history; not attempted.
- Runtime: shell default is Node 20.20.2; pinned Node 24.22.0 (`engine-strict=true`) is available at `~/.npm/_npx/fee7060b69ab3f2d/node_modules/node/bin`. All commands below ran with that directory first on `PATH`. VERIFIED.

## 2. Last verified completed milestone

PR-001/002 (governance + toolchain), evidence in `docs/BOOTSTRAP-VERIFICATION.md` (written 18:05). VERIFIED by file; its own commands were not re-run individually except as part of the full suite below.

## 3. Active PR and objective

**PR-003** — responsive marketing site, `packages/ui` design-system foundation, fictional public recipient profiles, review-only (non-transactional) appreciation form, safe metadata, responsive/a11y/performance evidence. Spec: `docs/superpowers/specs/2026-10-18-pr003-experience.md`. Plan: `docs/superpowers/plans/2026-10-18-pr003.md`. VERIFIED.

## 4. Already implemented (written 18:16–18:23)

| Area                                                                                                                                                                             | Status                                   |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| UI tokens (`packages/ui/src/tokens.css`) — brand #7A32F9/white/black, derived lavender, spacing, radius, motion                                                                  | VERIFIED                                 |
| UI primitives (`components.tsx/.css`): Button, ActionLink, Container, Card, Badge, InputField, TextareaField, Choice, Notice, EmptyState, Skeleton, Motion; reduced-motion rules | VERIFIED                                 |
| Marketing `/` (hero + live composer, manifesto, use cases, steps, promise/closing)                                                                                               | VERIFIED renders; **overflow bug** (§9)  |
| Profiles `/people/ada`, `/people/tobi` (SSG), unknown handle → `notFound()`; `loading.tsx`, `error.tsx`                                                                          | VERIFIED                                 |
| `AppreciationForm` — radios, custom amount (integer minor units, `parseDemoAmount`), message, review/edit/clear, focus management                                                | VERIFIED by e2e                          |
| Navigation (mobile disclosure, Escape closes), footer, share-link copy, SVG avatars                                                                                              | VERIFIED renders                         |
| Metadata helper: validated `SITE_URL`, canonical, noindex, OG/Twitter                                                                                                            | VERIFIED; references a **missing** image |
| `/about-preview`                                                                                                                                                                 | VERIFIED (200)                           |
| Tests: `apps/web/test/demo-amount.test.mjs`, `tests/e2e/shell.spec.ts` (3 tests × 2 projects); Playwright on port 3100                                                           | VERIFIED                                 |
| `@axe-core/playwright@4.14.0` added to root devDependencies and installed                                                                                                        | VERIFIED; **not yet used** in tests      |

Plan step 2 ("tests fail against bootstrap") INFERRED complete: `test-results/.last-run.json` (18:18) records all 3 tests failing, written before implementation files (18:20+).

## 5. Incomplete / missing

1. `pnpm lint` fails — 10 × `@next/next/no-html-link-for-pages` (internal `<a href>` should be `next/link`). VERIFIED.
2. `pnpm format:check` fails — 24 PR-003 files not Prettier-formatted. VERIFIED.
3. Marketing horizontal overflow in production build (`span.demo-orbit`). VERIFIED.
4. `/social/preview.png` referenced by metadata returns 404. VERIFIED.
5. `/design-system` specimen route missing (footer links to it → 404). VERIFIED.
6. `/preview-states` route missing. VERIFIED.
7. No axe scans, no 320px / zoom / reduced-motion e2e, no nav-disclosure keyboard test. VERIFIED by reading spec.
8. `docs/third-party-component-register.md` lacks axe-core entry. VERIFIED.
9. No `docs/PR-003-VERIFICATION.md`, no screenshots inspection record, no synthetic performance sample. VERIFIED.
10. Independent final review not done. INFERRED (plan unchecked, no artifact).

## 6. Files involved

`packages/ui/{package.json,tsconfig.json,src/*}`, `apps/web/{package.json,src/app/**,src/components/*,src/lib/*,public/illustrations/*,test/*}`, `tests/e2e/shell.spec.ts`, `playwright.config.ts`, root `package.json`, `pnpm-lock.yaml`. `apps/worker/package.json` modified at 18:08 (before PR-003 spec) — UNKNOWN change; not touched.

## 7. Relevant decisions

- Brand LOCKED #7A32F9/#FFFFFF/#000000; derived lavender tokens only (PRD 4.1 "PROPOSED derived purple shades").
- System fonts only, no remote fonts; no animation dependency. (spec)
- NGN is illustrative only; no fees, price truth, network, storage or URL persistence of drafts. (spec, AGENTS financial invariants)
- All preview routes `noindex, nofollow`; no sitemap of fictional accounts. (spec)
- Production e2e server on 3100; an existing dev server on :3000 (web) and API on :4000 are preserved. (plan)
- No API/DB/auth/payment work in PR-003; D-01…D-10 all OPEN.

## 8. Commands run (this session, Node 24.22.0)

| Command                                    | Result                                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| `pnpm install --frozen-lockfile --offline` | PASS — lockfile up to date, 7 projects                                                           |
| `pnpm format:check`                        | FAIL — 24 PR-003 files                                                                           |
| `pnpm lint`                                | FAIL — `@tipme/web#lint` 10 errors; 6/7 tasks pass                                               |
| `pnpm typecheck`                           | PASS — 7/7                                                                                       |
| `pnpm test`                                | PASS — 8/8 tasks, 0 failures                                                                     |
| `pnpm build`                               | PASS — 5/5 (Turbo cache hit); routes `/`, `/about-preview`, `/people/ada`, `/people/tobi` static |
| `pnpm exec playwright test`                | FAIL — 4 passed, 2 failed (marketing overflow, desktop + 360px)                                  |
| Overflow probe (scratch script) on :3100   | `demo-orbit` extends to 1336px @1280, 454px @360, 421px @320                                     |
| `curl` :3100                               | `/social/preview.png`, `/design-system`, `/preview-states` → 404                                 |

## 9. Known issues and risks

- Overflow occurs in production build but not in the long-running dev server on :3000 — UNKNOWN why (possibly stale dev compilation); production is authoritative.
- Format fix requires running Prettier on PR-003 files only (not a broad reformat of pre-existing files).
- No Git means no reviewable diff; review relies on this document.
- axe/automated checks do not replace manual assistive-technology testing.

## 10. Next smallest steps

See `docs/agent/ACTIVE_TASK.md`.

## 11. Scope boundaries

In: PR-003 web/UI/metadata/tests/docs. Out: PR-004+ (API health/correlation, DB/ORM, mock provider, checkout, dashboard), any payment SDK, real fees/currency decisions, analytics SDKs, dependency upgrades.

## 12. Not recoverable

- Previous agent's in-flight thinking after 18:23 (which step it was on). INFERRED: styling/asset polish within plan step 3.
- Why `apps/worker/package.json` changed at 18:08.
- Whether the user reviewed any PR-003 screenshots.

## Update — after takeover work (same day)

Every §5 item except the independent review is resolved. Details and command evidence: `docs/PR-003-VERIFICATION.md`. Final gate: format, lint 7/7, typecheck 7/7, unit 8/8, e2e 31 passed / 1 skipped. Independent review done; one keyboard-focus defect found and fixed. VERIFIED.

The `pnpm dev` processes (web :3000, API :4000, worker) present at audit start were no longer running mid-session. It is UNKNOWN whether a `pkill -n next-server` aimed at the takeover agent's :3100 server caused this or the processes ended with the previous session. Restart with `pnpm dev`; Docker Postgres/Redis were unaffected.

## Update — PR-004 (same day)

PR-004 is complete and VERIFIED: traceable API and worker foundation (OpenTelemetry → local Jaeger, pino JSON logs, trace ID as support reference, health/readiness, zod contracts, BullMQ worker with retries, idempotency and bounded shutdown, metrics, `pnpm trace:demo`). Final gate: lint, typecheck, unit (root 4, contracts 3, observability 10, api 17, worker 13, web 1), integration 12/12, e2e 33 passed / 1 skipped. Evidence: `docs/PR-004-VERIFICATION.md`; ledger: `.superpowers/sdd/2026-10-18-pr004/progress.md`.

Environment: Docker Desktop running with Postgres, Redis and Jaeger 2.21.0 healthy (`pnpm infra:down` stops them, keeping data). A local `.env` was created from `.env.example`. To run everything: `pnpm dev`, then `pnpm trace:demo`.

Open item not caused by this work: `docs/architecture/IMPLEMENTATION_BASELINE.md` appeared at 19:33 from another author and fails `prettier --check`, so `pnpm format:check` (and CI's format step) fails until its owner formats it.

## Reconciliation with `docs/architecture/IMPLEMENTATION_BASELINE.md` (v0.1)

The baseline (added by the user at 19:33) describes itself as a "PROPOSED engineering plan … NOT an audit of existing source code". Authority order (AGENTS.md): user instructions → PRD + accepted ADRs → AGENTS → docs → code. Where the baseline proposes something an accepted ADR or approved PR has since decided, the decision stands; the baseline is not used to reverse it.

### Scope conflict (needs the user's eye)

The reconciliation request says "PR-003 is the currently authorized scope". The repository shows **PR-004 complete**, built after the user explicitly authorised it in this session ("Sure, let's go with the PR-004"); evidence in `docs/PR-004-VERIFICATION.md`. Per "do not reverse accepted decisions" and "preserve existing work", PR-004 is kept, not rolled back. INFERRED: the request text predates PR-004. No PR-005+ work has started.

### LOCKED product decisions — all consistent

| Baseline LOCKED item                            | Repository state                                                         | Label                  |
| ----------------------------------------------- | ------------------------------------------------------------------------ | ---------------------- |
| Appreciation-first identity, links and QR       | Marketing and profile copy appreciation-first; QR not built (PR-008)     | VERIFIED / QR deferred |
| Guest payer flow; recipient accounts; dashboard | Guest review-only form (no money); accounts/dashboard not built (PR-008) | VERIFIED / deferred    |
| Brand #7A32F9 / #FFFFFF / #000000               | `packages/ui/src/tokens.css`                                             | VERIFIED               |
| Accessible, observable, financially correct     | axe + keyboard e2e (PR-003); tracing/logs/health (PR-004); no money code | VERIFIED               |
| Ethical funnel tracking                         | No analytics yet (PR-009)                                                | Deferred               |

### PROPOSED engineering items vs repository

| Baseline proposal                                     | Repository                                                     | Status                                                     |
| ----------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------------------------- |
| apps/web, api, worker; packages ui, contracts, config | Present (+ `packages/observability`, ADR-0005)                 | VERIFIED                                                   |
| `packages/analytics`                                  | Absent; event contract is PR-009                               | Not built — do not create early                            |
| Postgres + Redis                                      | Running locally; no schema (ADR-0002 pending, PR-005)          | VERIFIED                                                   |
| OpenTelemetry + error monitoring                      | OTel + local Jaeger (ADR-0005); Sentry deferred on budget D-08 | Partly done, by decision                                   |
| REST + OpenAPI                                        | REST yes; **no OpenAPI document** (PRD P0 "Publish OpenAPI")   | Gap → PR-005/006                                           |
| Response envelope (PRD: `{data, meta?, error?}`)      | Errors use `{error:{…}}`; successes return bare objects        | **Discrepancy** — decide before PR-005 adds real endpoints |
| `X-Request-ID` / trace IDs                            | `X-Request-Id` = trace ID (headers are case-insensitive)       | VERIFIED                                                   |
| Transaction/outbox, payment state contract, ERD       | None (PR-005/006)                                              | Not started, correctly                                     |
| CDN/WAF, staging, backups                             | None; no hosting account or Git remote                         | UNKNOWN / blocked                                          |

### Route inventory vs repository

| Baseline route                                                  | Repository                                                      | Notes                                                                                                                                                                   |
| --------------------------------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`                                                             | `/` (sections `#how-it-works`, `#made-for-you`, `#our-promise`) | VERIFIED                                                                                                                                                                |
| `/how-it-works`, `/for-creators`, `/for-professionals`, `/help` | Not separate pages                                              | PRD lists `/for-teams-later` instead of `/for-professionals`; the two sources disagree. Not in PR-003's approved spec.                                                  |
| `/legal/*`                                                      | **Missing**                                                     | Delivery plan PR-003 requires "legal placeholders clearly labeled" → **unfinished PR-003 item**                                                                         |
| `/@handle`, `/@handle/tip`                                      | Fictional profiles at `/people/[handle]`                        | **Open decision**: PRD says "/@handle or /handle (route decision pending)"; `/people/` was a PR-003 choice for noindex demos. Choose before real profiles (PR-007/008). |
| `/tip/receipt/:id`, auth, dashboard, `/ops`                     | Not built                                                       | PR-007–PR-009                                                                                                                                                           |
| (not in baseline)                                               | `/about-preview`, `/design-system`, `/preview-states`           | Development-only, noindex (PR-003)                                                                                                                                      |

### Sprint 0 items

A0-01 repo audit: DONE (this handoff; no longer "blocked on source"). A0-02 tokens/primitives: DONE (PR-003). A0-03 journey screenshots: partly (PR-003 evidence; checkout states await PR-007). A0-04 inspiration register: register exists, no third-party UI adopted. A0-05 user research, B0-01 provider/legal spike: UNKNOWN, outside code. B0-02/03/04: PR-005/006. B0-05: CI file and local observability done; staging and backups blocked (no accounts or remote).

### Could not be recovered (UNKNOWN)

Existing TipMe prototype or brand assets (baseline blocking input 1); launch country and currency (D-01; NGN remains illustrative); processor, fee policy, settlement owner; team, timeline, budget, deployment accounts.

### Verification run during reconciliation

Node 24.22.0 / pnpm 10.33.0 pinned and matching; `pnpm install --frozen-lockfile --offline` up to date; governance scan PASS; root script tests 4/4; `docker compose config` PASS; Postgres, Redis and Jaeger healthy. Full gate (lint, typecheck, unit, build, integration 12/12, e2e 33 + 1 skipped) passed earlier this session after the last code change. The baseline file itself fails `prettier --check` and was left unmodified.

### Decisions applied after reconciliation (user: "stick with the PRD"; `/@handle` chosen by the user)

- Profiles: `/@handle` served by a rewrite to the internal `people/[handle]` route (an App Router folder starting with `@` is a parallel-route slot); `/people/:handle` → 308 → `/@:handle`; canonicals, share links and every internal link updated. VERIFIED by e2e and curl.
- API: `/v1` successes wrapped in `{ data }` (`ApiDataResponse<T>`); `trace:demo` updated. VERIFIED by integration 12/12.
- Marketing: `/how-it-works` and `/for-creators` added, reusing extracted home components (`components/marketing.tsx`); main navigation links to them. VERIFIED by e2e, axe and screenshots.

## Update — PR-005 (same day)

PR-005 is complete and VERIFIED: custody-neutral double-entry ledger and money records (`packages/domain`, `packages/database` with Drizzle and four migrations, outbox relay in the worker). Final gate after the review fix pass: lint 13/13, typecheck 13/13, unit (root 4, domain 11, contracts 3, observability 10, database 2, api 17, worker 13, web 1), build, `db:migrate`, integration 61/61, e2e 49 + 1 skipped. User decisions: both proofs required; custody-neutral ledger; Drizzle (after comparing with Knex); custodial wallet model recorded as PROPOSED under D-04.

Local database `tipme_local` is migrated (through 0003) and seeded with Ada and Tobi. The worker now requires `DATABASE_URL`.

PR-005 follow-up: all review minors fixed (migrations 0004, 0005); integration 73/73. See `docs/PR-005-VERIFICATION.md`.

## Update — PR-006 (same day)

PR-006 complete and VERIFIED: provider interface and mock provider (`packages/payments`), signed webhook endpoint, unmatched-event storage, background reconciliation, `pnpm mock:pay`. All nine agreed scenarios pass automatically; succeed, duplicate, forged, payout-paid and no-reply (~170 s) also passed live. Gate after review fixes: integration 106/106, e2e 49 + 1 skipped. The API and worker now need `NODE_ENV` set and `MOCK_PROVIDER_WEBHOOK_SECRET` (in `.env`). Migrations through 0008 applied locally.

PR-006 follow-up: all review minors fixed, including payout reconciliation (migration 0009); integration 118/118. The worker no longer needs `MOCK_PROVIDER_WEBHOOK_SECRET` (the API still does).

## Update — PR-007 (19 October)

PR-007 complete and VERIFIED: guest checkout with pretend payments only. User decisions: fast prebuilt profile; confirmation screen that only reports verified outcomes; recognition option B (after confirmation, celebrate, never compare); memory on the phone only, opt-in. Gate after the review fix pass: lint 15/15, typecheck 15/15, unit 17/17 tasks, build 9/9, integration 145/145, e2e 77 + 1 skipped (twice). Lab LCP: `/@tobi` ≤ 712 ms, `/tip/<id>` ≤ 628 ms (throttled, lab only). See `docs/PR-007-VERIFICATION.md`, ADR-0008, ledger `.superpowers/sdd/2026-10-18-pr007/progress.md` (all rulings and 10 deferred minors).

- New required setting: `STATUS_TOKEN_SECRET` (generated into the local `.env`, value never printed). Also `WEB_ORIGIN`, `NEXT_PUBLIC_API_ORIGIN`, `RATE_LIMIT_*_PER_MIN`.
- e2e now starts web (3100), API (4100) and worker against `tipme_test` with test-only secrets; `pnpm perf:lab` repeats the LCP sample.
- `docs/architecture/IMPLEMENTATION_BASELINE.md` was reformatted (prettier whitespace only) by this PR's first `pnpm format`; it now passes `prettier --check`. Earlier PRs had left it untouched on purpose; flagged to the user.

PR-007 follow-up: all ten review minors fixed (see `docs/PR-007-VERIFICATION.md`). Integration 149/149, e2e 87 + 1 skipped. New optional setting `TRUST_PROXY_HOPS` (default 0). The return URL from the provider no longer carries the receipt token; the tipping tab keeps it in `sessionStorage`.

The user accepted the whitespace-only reformat of `docs/architecture/IMPLEMENTATION_BASELINE.md` (19 October) and authorised PR-008.

## Update — PR-008 (19 October)

PR-008 is complete and VERIFIED: recipient accounts and dashboard.

- **Accounts:** phone + code sign-in (pretend WhatsApp/SMS), open sign-up with handles, live / not live / deleted pages, and public/private profile details.
- **Dashboard:** dashboard with proof, pretend withdrawals, and styled QR codes.
- **Notifications and recovery:** in-app and pretend email notifications, email verification, phone change, and recovery with a 24-hour hold.
- **Reports and moments:** weekly reports, plus moments with fee-free and capped cash rewards (pretend).

User decisions:

- sign-in by phone number with WhatsApp/SMS codes, email as backup;
- sign-up included in this PR;
- page states and public/private switches;
- phone and email private by default and free;
- QR styles with premium marked "free in preview";
- notifications in-app and by email, no SMS;
- rewards: fee-free by default, cash bonus = a share of fees, under a monthly budget.

Gate after the review fix pass: lint 15/15, typecheck 15/15, unit 17/17 tasks, build 9/9, migrations through 0016, integration 225/225, e2e 105 + 1 skipped. Lab LCP: profile ≤ 936 ms, dashboard ≤ 724 ms. See `docs/PR-008-VERIFICATION.md`.

## Update — Git import and hosting assessment (19 October 2026)

User authorized Git initialization, logical commits and push. Initialized main with no prior history. Existing PR-009 source exceeds the prior continuity status; preserved without certifying completion. See `docs/HOSTING-ASSESSMENT.md` for current architecture, hosting blockers, commit grouping and fresh verification limitations.

Files changed by this task: `docs/HOSTING-ASSESSMENT.md`, `docs/agent/ACTIVE_TASK.md`, `docs/agent/HANDOFF.md`; Git metadata initialized. Application source and migrations unchanged. Formatting, lint, typecheck, build and unit command passed (Turbo cache used); integration and browser checks not rerun. Common credential-pattern scan found no candidates; local secrets and generated outputs excluded.

Push destination is pending user input. Six logical import commits completed; status/history verified and worktree clean. Next exact step: obtain the destination, configure origin and push main. Hosting remains an assessment; production startup deliberately rejects the only available mock providers, and remote maintenance scripts are not yet provided.

## Update — GitHub push (19 October 2026)

User authorized pushing to their authenticated account. Created private `TheSaviourEking/Tipme` at https://github.com/TheSaviourEking/Tipme and successfully pushed all six import commits. `main` tracks `origin/main`. This documentation follow-up records completion; application source unchanged. Next step: agree hosting budget, domain and preview scope before deployment work.

## Update — free private demo scope (19 October 2026)

User chose a private pretend-payment demo and free hosting only. Assessed Render free compute/Key Value and Neon free Postgres from official documentation. Proposed a single guarded web/API/worker service; not implemented or provisioned. Free-tier sleep, queue loss and database compute limits mean this is an intermittent demo. Need a memory-fit test, explicit hosted-preview mode, protected ingress and controlled migration path. Docker available, existing local services healthy. Asked user about Render/Neon accounts and acceptance of shared-password/sleeping demo behavior. Next: resolve those inputs and implement the deployment slice; no real-money enablement.

## Update — PR-009 (19 October 2026)

PR-009 implemented by the PR-009 session (inline plan execution):

- **Admin area:** staff-only `/ops` with Owner role, authenticator second step, session-bound grants and an append-only audit log.
- **Issues inbox:** evidence, private reveal with a reason, and money-free actions.
- **Analytics:** anonymous, collection off in production until D-07.
- **Dashboards:** health and visibility, plus the manual Market page.

Migrations 0017–0021. Integration 276/276 after the review fixes; e2e 121 + 1 skipped before the concurrent hosting changes. See `docs/PR-009-VERIFICATION.md` and ADR-0010. Review fixes are committed on `feat/pr-009-010-admin-release` (see ACTIVE_TASK). Failures now seen in format/unit/hero e2e come from the concurrent hosting session's files.

## Update — PR-010 (20 October 2026)

PR-010 (release rehearsal and staging) implemented by the PR-009/010 session:

- **Release check:** `pnpm release:check`, read-only or full. The full mode runs as a tagged rehearsal, hidden from views and never deleting money or audit rows.
- **Staging setup:** `deploy/` holds the Docker Compose for the VPS (Caddy, API, worker, Postgres, Redis, backups) and `apps/web/vercel.json`. One preview password covers both hosts.
- **Operations:** deploy and rollback scripts, encrypted snapshot backups with a restore drill and a real-restore tool, runbooks, ADR-0011.

All of it is proven on a local copy of staging (`pnpm staging:local:up`). Integration 294/294; e2e green except the hosting session's hero test. Committed on branch `feat/pr-009-010-admin-release` (not pushed). Next: the user provides the VPS; wire in with `docs/runbooks/staging-setup.md`.

## Staging web deployment — 21 October 2026

User confirmed dev is the staging branch. Vercel domain mapping already points to dev. Empty trigger commit 0b074fc was skipped as not affected. Added apps/web/DEPLOYMENT.md to document the branch contract and trigger a real web preview; no runtime behavior changed. Next: push dev and verify deployment plus domain.

## Update — Slack deployment notifications & fix summaries (23 October 2026)

Added automated Slack deployment notifications and fix summaries:

- `scripts/notify-slack.mjs`: parses Conventional Commits from git history into categorized Bug Fixes (`fix:`), Product Features (`feat:`), and maintenance changes, formatting a rich Slack Block Kit message. Supports `--dry-run`, custom ranges, and gracefully skips if `SLACK_WEBHOOK_URL` is omitted.
- `scripts/notify-slack.test.mjs`: unit tests (6/6 passing) verifying commit parsing, Block Kit payload structures, failure handling, and dry-run execution.
- `.github/workflows/deploy-staging.yml`: added `fetch-depth: 20` and a `Notify Slack` step running on `if: always()` after release checks.
- `docs/runbooks/staging-setup.md`: documented the optional `SLACK_WEBHOOK_URL` secret.
  Verification: all 31 script unit tests pass; `pnpm format:check` and governance pass; ESLint passes with 0 errors.

## Update — buildable-now slices, part 2 (26 October 2026)

Profile reports, CSV export, email preferences and profile photos (migrations 0030–0032) are uncommitted on `feat/profile-composition` after `4752f43`. Real-browser testing found two bugs that unit and integration tests could not: Chrome embeds an sRGB colour profile in every WebP (the server now strips it instead of refusing), and the report endpoint was missing from the API's cross-origin allow-list. Both are fixed and covered by `tests/e2e/photos-and-reports.spec.ts` and a CORS integration test. Design-stack e2e 63/63; integration 133/133. Full `pnpm test:e2e` on :3100/:4100 has still not been run on this branch.

## Update — dev merged into feat/profile-composition (26 October 2026)

dev's PR-012/PR-013 features won where both branches built the same thing; this branch adds the redesign, CSV export, staff-set fees and fee-free grants (ADR-0014, migration 0038, admin Pages screen) and turns off automatic milestone rewards. Verified on throwaway containers and the isolated design stack (web 3300, API 4300, `tipme_design`): integration 339/339 (62 files, all database files included), e2e 75/75 with `tests/e2e/stack.ts` temporarily pointed at that stack (reports/qr specs and the four tests that open `tipme_test` excluded), typecheck, lint, format, unit and docs tests. Not run: the full `pnpm test:e2e` on 3100/4100 (held by another worktree's servers). Note: an e2e run applied migration 0038 to the local `tipme_test`; reverting it was blocked, so it is still there.

# Update — Production countdown for usetipme.xyz (26 October 2026)

Work is isolated on `feat/production-countdown`, based on the verified
`feat/profile-composition` state. The launch target is 27 October 2026 at 00:00
Lagos time, represented unambiguously as `2026-10-26T23:00:00Z`.

Implementation state: user-facing routes rewrite to `/coming-soon` before the
target while preserving the requested URL; framework assets and required
operational routes remain reachable. Rewrites are no-store/noindex. At and after
the target the normal app and legacy/short redirects resume automatically, and a
direct stale `/coming-soon` request goes home. Invalid or timezone-less launch
settings fail at build/start; an unset setting leaves every non-countdown
environment unchanged.

The page uses the project wordmark, warm canvas, editorial headline, tactile
four-key timer and concentrated purple seconds key. It hides global chrome,
suppresses misclassified web-vitals telemetry, publishes a dedicated OG image,
announces time accessibly at most once per minute, disables motion when requested
and reloads the preserved route at launch. The 320px and 1440px renders were
inspected and accepted in-session.

The branch was rebased onto current `origin/dev` and is now 6 commits ahead, 0
behind. Validation on the rebased branch: `pnpm test` (54 root tests plus 18
successful package tasks, including 55 web tests), `pnpm lint`, `pnpm typecheck`,
`pnpm build` (9/9 tasks, cached), `pnpm format:check`, and focused countdown
Playwright (3/3) all pass. The earlier uncached Webpack production build also
passed. Browser coverage includes axe, 320px reflow, reduced motion, response
headers, metadata, route preservation and operational exemptions.

The launch branch remains a source change only; no live Vercel configuration or
deployment was changed. The production API origin is still a separate unresolved
launch dependency.

Whole-branch review caught the root `/opengraph-image` being rewritten to the
countdown HTML. The root image route is now exempted and unit/browser regression
tests verify it stays an image response during the gate. After the fix,
`pnpm --filter @tipme/web test`, web lint/typecheck, `pnpm build`, and focused
countdown Playwright (3/3) pass.

Release steps and the `www`/apex authority boundary are in
`apps/web/DEPLOYMENT.md`. PR #21 was merged into `dev` on 26 October 2026. Do
not treat that PR as a production deployment or production API fix.

## Navbar / copy / purpose state

Verified in the current branch: repository unit tests (web 55/API 31/contracts 9/database unit 3), typecheck, lint, build and formatting. Contract and database integration tests for purpose were added, plus checkout E2E request coverage. Database integration and browser E2E execution remain unrun because an isolated local stack was unavailable; migration 0039 was not applied.

## Recipient onboarding path

- In `feat/production-countdown`, homepage recipient journey, visible demo caption, first-day dashboard checklist (including a clearly unavailable payment/payout step), business coming-soon wording and mailto interest handoff, and E2E assertions were added. Existing unrelated changes in this worktree were preserved.
- Verified: `pnpm --filter @tipme/web test` (55/55), `pnpm --filter @tipme/web exec tsc --noEmit`, targeted ESLint, `pnpm --filter @tipme/web build`, Prettier, `git diff --check`, and Playwright test discovery (30 tests found across the two focused specs). Local browser review confirmed the full Ada caption is visible, the business-interest email draft is correctly formed, and a 400px viewport has no horizontal overflow.
- Not run: Playwright E2E execution (local stack/database not started) and any payment account onboarding.
- Business contact uses a mailto draft to `usetipme@gmail.com` (provided by the product owner); it does not submit or store data on TipMe servers. Browser-based form verification is covered by a new E2E assertion, but E2E was not executed.
- Still blocked: sandbox payment account onboarding remains on the separate Bachs branch; real payout onboarding remains blocked on D-01–D-07.
- Next exact step: integrate sandbox account setup after the Bachs branch is merged; do not describe it as a live payout path.

## /for-businesses layout fix (2026-10-27)

Recomposed into `.business-page` (max-width 44rem, centred, spaced intro with `lead-copy`) and the interest form as a raised card. Checked visually at desktop and 400px (no overflow; the browser tool constrained the requested 320px viewport to 400px). Copy and labels unchanged; E2E not run (no stack).

## Update — Bachs gap remediation (27 October 2026)

Tasks 1–14 are implemented on `feat/provider-integrations-bachs` through `9132bcc`: payment confirmation and expiry safety, clean checkout refusals, authoritative account readiness with webhook refresh, withdrawal blocking for Bachs money, a secretless worker, refund/dispute money issues (migration 0041), opaque IDs, sandbox error-shape handling, production-origin enforcement, immediate webhook reconciliation, 15-minute receipt polling and safe unknown-outcome diagnostics. The plan ledger has the per-task commands and rulings. The original nine-task checkpoint passed integration 364/364, unit 18/18 + 55/55, typecheck and lint 15/15; later tasks have targeted evidence in the ledger.

The payer-total-only public tip summary is now prepared for its own UI commit with matching design and E2E expectations. Fresh checks passed: web unit 56/56, web lint, web typecheck, targeted Prettier, `git diff --check`, and a Next production Webpack build. The default Turbopack build failed for an environment restriction (its CSS worker could not bind a local port), not a source error. Full browser E2E was not run because its setup resets the test database.

- Home hero simplified (later commit, 10 Dec 2026, owner's reference of the live hero): `app/page.tsx` (live copy; no pill or ticks), `components/home/hero-cards.tsx` (three fanned cards and the QR that bounce, `home-hop`; no drag, Reset or tip note), `sections.tsx` (photos and covers as slots), `home.css`. Tests: e2e `home.spec.ts` (drag tests replaced by a cards test, phone fit, `home-hop`), review screen "Hero tip sent", `example-handles` comment. Passed: web typecheck, eslint (web and tests), `tsconfig.tools.json`, web unit 1507 of 1509 then the two failures fixed (a 13px side amount; `route-css` needs a fresh build) and `route-css`, `crisp-text`, `example-handles` 19 of 19 on the production build; in Chromium on the dev server: 1440, 390 and 360 fit with 44px buttons, Tip with no API request but the vitals beacon, axe clean at 1440 and 390 with motion on and off, nothing running under reduced motion. NOT run: the e2e suite.
- For businesses demo simplified (later commit, 10 Dec 2026): `customer-demo.tsx` (one card, people as rows with On shift, no phone frame or step bar), `for-businesses/page.tsx` (no panel or waves), `business.css`. Checked in Chromium on the dev server at 1440 and 390: the whole flow (person, Tip, tag, Send, Start again), the QR clear of every button, no overflow, axe clean with motion on and off, nothing running under reduced motion; typecheck, eslint, `crisp-text`, and `route-css` on a fresh build. NOT run: e2e `marketing.spec.ts`.
- Business sign-up preview simplified (later commit, 10 Dec 2026): `app/sign-up/business-stage.tsx` and `.css` (no panel, waves or phone frame; the card and code bounce; next steps as a numbered list; the empty name and location no longer fade, which failed contrast with motion on). Checked in Chromium on the dev server at 1440 and 390: layout, the code clear of the card's lines, no overflow, axe clean with motion on and off, nothing running under reduced motion; typecheck, eslint, prettier, `crisp-text`, `sign-up-path`, and `route-css` on a fresh build. Not walked through the four steps again (the preview's logic is unchanged). NOT run: e2e `business-signup.spec.ts`.
- Business sign-up preview removed (later commit, 10 Dec 2026, owner): `business-stage.tsx` and `.css` (one centred column; preview, code tile and next steps gone), `sign-up-flow.tsx` (no draft or host state, `BusinessStage` takes `promises` only), `business-steps.tsx` (no `onDraft`). Checked in Chromium at 1440 and 390: layout, no overflow, axe clean with motion on and off; typecheck, eslint, prettier, `crisp-text`, `sign-up-path`, `business-setup-form`, `route-css` on a fresh build. NOT run: e2e `business-signup.spec.ts`.
- Business sign-up right side back (later commit, 10 Dec 2026, owner): `business-stage.tsx` and `.css` (two columns from 64rem; the right is `BusinessVisual`, the /for-businesses customer demo plus code, sticky), new `components/business-marketing/business-visual.tsx` (shared with `for-businesses/page.tsx`, which now uses it) and `customer-demo.css` (the `.biz-visual` and `.cd-*` rules moved out of `business.css`), both marketing sheets import it, `route-css.test.mjs` lists it. Checked in Chromium on the owner's dev server (not started by the agent) at 1440 and 390: layout, the demo's first press, no overflow, axe clean on both pages with motion on and off, nothing running under reduced motion; typecheck, eslint, prettier, `crisp-text`, `sign-up-path`, `seo`, `who-choices`, the marketing-sheets test of `route-css`. NOT run: `route-css`'s built-page tests (a production build would overwrite the running dev server's `.next`), e2e.
- Business sign-up demo enlarged (later commit, 10 Dec 2026, owner): `business-stage.css` only (from 64rem `.bsu-aside` makes the demo 32rem wide, taller rows, bigger code tile held inside the column). Checked in Chromium on the owner's dev server at 1440, 1024 and 390: no overflow, axe clean with motion on and off; `crisp-text`. NOT run: e2e, `route-css` built-page tests.
- Pro hero shows Pro pages (later commit, 10 Dec 2026, owner's sketches): new `components/marketing/pro-phones.tsx` (three phones, `pp-hop` bounce, Zainab's amounts and pretend Tip), `app/pro/page.tsx` (phones in the hero; the offer and chips in a new `#pro-price` section; "See the price" → `#pro-price`), `pro.css` (`.pp-*`, `.pro-price`, `.pro-page { overflow-x: clip }`), `pro-offer.tsx` (foot key shows once the block is scrolled past, read on scroll instead of IntersectionObserver). Checked in Chromium on the owner's dev server at 1440, 1024 and 390: layout, no overflow, the amount and Tip presses, foot key hidden at load and shown at Questions on a phone, axe clean with motion on and off, nothing running under reduced motion; typecheck, eslint, prettier, `crisp-text`, `example-handles`. NOT run: e2e (`pro-buy.spec.ts`, `pro-page.spec.ts`), `route-css` built-page tests.
