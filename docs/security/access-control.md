# Access-control matrix

PRD §15 (7). Who may do what in TipMe, and the proof that the server enforces it. The route and permission tables below are **generated from the API's committed description**, `docs/api/openapi.json`, which is itself generated from the running API and checked by `pnpm api:openapi --check` and its test (`pnpm docs:generate` rewrites the tables), and `scripts/generate-docs.test.mjs` fails when they are stale or when a route is added that nobody has reviewed. Everything is enforced on the server; hiding a button is never the control.

Status: the code can move real money once the owner works through `docs/runbooks/live-activation.md`, and it stays pretend until then. Nothing here approves real payments (`docs/00-DECISIONS.md`).

## Who the actors are

| Actor                | How TipMe knows them                                                                                                                                                                                                                                             | What they can reach                                                                                                                                                                     |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Visitor**          | Not at all (no account, no cookie)                                                                                                                                                                                                                               | Public pages, quotes and tip initiation, the profile report form, health checks                                                                                                         |
| **Supporter**        | The **status token** of their own tip (an HMAC over the tip id; sent as a bearer token)                                                                                                                                                                          | The receipt of that one tip, nothing else                                                                                                                                               |
| **Recipient**        | Phone number plus a 6-digit code (valid 10 minutes; five wrong codes lock the number for 15 minutes). Session cookie `tipme_session` (HttpOnly, SameSite=Lax, Secure; ends 30 days after sign-in, however often it is used; revocable per device)                | Only their own page, tips, balance, withdrawals, settings and notifications                                                                                                             |
| **Staff**            | A recipient account that is also in the staff table, **plus** an admin grant after an authenticator (TOTP) code. The grant lasts at most 12 hours and ends after 1 hour idle; five wrong codes lock admin access for 15 minutes                                  | What their role's permissions allow, below                                                                                                                                              |
| **Payment provider** | A signature over the raw request body, with a 5-minute replay window                                                                                                                                                                                             | Delivering payment events (`POST /v1/webhooks/mock` while payments are pretend)                                                                                                         |
| **Release check**    | A bearer token, and only on copies that say `RELEASE_KIND=test` (anything else answers 404). To check the admin journey it also signs in as a staff member with the `release_check` role, using an authenticator secret held in the GitHub `staging` environment | Opening and finishing rehearsal runs; with its staff account, what the `release_check` role allows                                                                                      |
| **CI (changelog)**   | A signature over the raw request body with `CHANGELOG_SIGNING_SECRET` (HMAC-SHA256 of timestamp and body), with a 5-minute window. Without the secret the routes answer 404                                                                                      | Sending a merged pull request's draft, asking which entries an environment has not run yet, and marking the ones a deployed version contains. It can never read or change anything else |
| **System**           | Runs inside the private network (API, worker, Postgres, Redis)                                                                                                                                                                                                   | Not reachable from the internet; on the server only Caddy publishes ports (80 and 443)                                                                                                  |

## Rules that hold everywhere

1. **The server decides.** Every route checks who is calling before it reads or writes anything.
2. **A recipient acts only on their own data.** Each `/v1/me/*` route finds the page from the signed-in user's id, never from an id in the request. A tip, message or withdrawal that belongs to another page is answered as "not found".
3. **The admin area hides itself.** Anyone who is not signed-in staff gets `404` on every admin route. Signed-in staff without a live grant can reach only `GET /v1/ops/me`, authenticator enrolment and the grant itself; everything else answers `404` until they have one. A permission the role lacks gets `403`.
4. **State-changing requests with a session need the CSRF check:** the web app's exact `Origin` and the `x-tipme-csrf: 1` header, which a cross-site form cannot send. Reads never change anything.
5. **Public routes that change state are rate-limited** per client address (a /64 for IPv6), in Redis. The exceptions are the pretend-only routes (mock checkout, diagnostics, the weekly-report trigger), which are refused in production; the test lists them so a new one is reviewed too. If Redis is down the limiter lets requests through and logs the failure (availability over throttling; see the threat model).
6. **No route returns phone numbers, emails or supporter messages to staff by default.** A message is revealed only through the `private.view` permission with a written reason, and every reveal is audited. The same reveal also shows the recipient's full phone number and email.
7. **CORS** allows only the web app's origin. Credentials are allowed only on `/v1/auth/`, `/v1/me/`, `/v1/ops/`, `/v1/handles/`, `/v1/dev/`, `/v1/referrals/`, `/v1/tip-invites` (the session, or the secret a signed-out supporter's browser holds), `/v1/report-links/` (the cookie a right code gave an accountant's browser) and `/v1/oauth/authorize/` (the consent page) (and on every route in a private preview, where the preview cookie must travel). Checkout never sends them.
8. **Private previews** (staging) put a password gate in front of the web app and the API; only health, release info, backup health, payment reserve health and signed webhooks pass without it.
9. **Every privileged change is audited** (who, what, when, why) in an append-only table. Most admin actions move no money, and there are no refunds or ledger adjustments in the admin. Three can affect money leaving: the takeover freeze and the withdrawals switch stop withdrawals, and Resume queues a payout that was never tried, which then sends real money on a live copy.

## Staff roles and permissions

**Owner** is built in and holds every permission. **release_check** is the release check's own staff account and holds only `issues.view`, `issues.resolve`, `analytics.view` and `audit.view`; it can't be edited or given from the dashboard. Staff with `staff.manage` add people, and create custom roles (a name and a set of permissions, with no code change), from the dashboard. Support, Finance and Marketing are starter roles. A person's access is their role's permissions, plus additions, minus removals, read on every request. Anything outside it gets `403` (tested). `pnpm ops:grant-owner` stays as the server-side way in if every owner is locked out.

Serious actions wait for a second qualified person, and run alone with an alert when nobody else qualifies. Switching withdrawals off, freezing a page and ending sessions take no fresh code, so they work first time; switching on and releasing a freeze take one. Releasing a freeze is one person, audited and alerted, and not on your own page while someone else could do it. `docs/runbooks/admin-roles.md` has the rules, and none of this approves a regulatory decision.

| Permission          | What it allows                                                                                                                     |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `issues.view`       | Read the issues inbox and an issue's evidence; add notes                                                                           |
| `issues.resolve`    | Resolve an issue, with a reason                                                                                                    |
| `pages.suspend`     | Pause or restore a page, with a reason the recipient sees; view a page's cover or photo (audited) and remove either, with a reason |
| `recoveries.cancel` | Cancel a pending phone-number move (email recovery), with a reason                                                                 |
| `analytics.view`    | Read the Overview, visibility and market numbers                                                                                   |
| `market.edit`       | Add, edit or archive hand-entered market observations                                                                              |
| `audit.view`        | Read the audit log                                                                                                                 |
| `payments.recheck`  | Ask the payment provider for the current status of a payment or withdrawal                                                         |
| `private.view`      | Reveal a supporter's message and similar private detail, with a reason (audited)                                                   |
| `pages.plan`        | Look a page up and move it between Free and Pro, with a reason                                                                     |
| `search.view`       | Search pages, tips, withdrawals and ledger entries (ids and labels only; audited by length)                                        |
| `fees.manage`       | Set one page's TipMe fee or return it to the standard 10%, and grant fee-free tips, each with a reason (ADR-0014)                  |
| `developers.view`   | Read the developer apps queue and an app's details (public API step 8)                                                             |
| `developers.manage` | Approve, reject, suspend or restore a developer app, with a reason the developer sees (audited)                                    |

### Which routes each permission unlocks

<!-- prettier-ignore-start -->
<!-- generated:permissions -->

| Permission | Routes it unlocks |
| --- | --- |
| `accounts.reset` | GET `/v1/ops/pages/{profileId}/reset`<br>POST `/v1/ops/pages/{profileId}/reset`<br>POST `/v1/ops/pages/{profileId}/reset/cancel` |
| `analytics.view` | GET `/v1/ops/market`<br>GET `/v1/ops/market/series`<br>GET `/v1/ops/metrics/health`<br>GET `/v1/ops/metrics/visibility` |
| `announcements.send` | GET `/v1/ops/announcements`<br>POST `/v1/ops/announcements`<br>GET `/v1/ops/announcements/{id}`<br>PUT `/v1/ops/announcements/{id}`<br>POST `/v1/ops/announcements/{id}/cancel`<br>POST `/v1/ops/announcements/{id}/send`<br>POST `/v1/ops/announcements/{id}/test`<br>POST `/v1/ops/announcements/preview` |
| `audit.view` | GET `/v1/ops/audit`<br>GET `/v1/ops/staff-activity` |
| `bank_names.review` | POST `/v1/ops/businesses/bank-name-reviews/{reviewId}/approve`<br>POST `/v1/ops/businesses/bank-name-reviews/{reviewId}/refuse`<br>GET `/v1/ops/collect/bank-names`<br>POST `/v1/ops/collect/bank-names/{reviewId}/approve`<br>POST `/v1/ops/collect/bank-names/{reviewId}/refuse`<br>POST `/v1/ops/giving/bank-name-reviews/{reviewId}/approve`<br>POST `/v1/ops/giving/bank-name-reviews/{reviewId}/refuse` |
| `businesses.manage` | POST `/v1/ops/businesses/{id}/daily-limit`<br>POST `/v1/ops/businesses/{id}/name-changes/{changeId}/approve`<br>POST `/v1/ops/businesses/{id}/name-changes/{changeId}/refuse`<br>POST `/v1/ops/businesses/{id}/owners/{managerId}/remove`<br>POST `/v1/ops/businesses/{id}/restore`<br>POST `/v1/ops/businesses/{id}/suspend`<br>POST `/v1/ops/businesses/{id}/verify` |
| `changelog.edit` | GET `/v1/ops/changelog`<br>GET `/v1/ops/changelog/{number}`<br>PUT `/v1/ops/changelog/{number}`<br>POST `/v1/ops/changelog/{number}/ask`<br>POST `/v1/ops/changelog/{number}/withdraw` |
| `changelog.publish` | GET `/v1/ops/changelog`<br>GET `/v1/ops/changelog/{number}`<br>PUT `/v1/ops/changelog/{number}`<br>POST `/v1/ops/changelog/{number}/approve`<br>POST `/v1/ops/changelog/{number}/withdraw` |
| `collect.manage` | POST `/v1/ops/collect/disputes/{id}/evidence`<br>POST `/v1/ops/collect/disputes/{id}/evidence/files`<br>POST `/v1/ops/collect/disputes/{id}/evidence/files/{index}/remove`<br>POST `/v1/ops/collect/disputes/{id}/release-hold`<br>POST `/v1/ops/collect/refunds/{tipId}/record-paid`<br>POST `/v1/ops/collect/same-bank/{profileId}/clear`<br>POST `/v1/ops/collect/transfers/{id}/record-paid`<br>POST `/v1/ops/collect/transfers/{id}/retry`<br>POST `/v1/ops/collect/transfers/{id}/review`<br>POST `/v1/ops/older-accounts/{profileId}/offer`<br>POST `/v1/ops/older-accounts/{profileId}/offer/{moveId}/withdraw` |
| `collect.view` | GET `/v1/ops/collect/disputes`<br>GET `/v1/ops/collect/disputes/{id}`<br>GET `/v1/ops/collect/held`<br>GET `/v1/ops/collect/reserve`<br>GET `/v1/ops/collect/same-bank`<br>GET `/v1/ops/collect/transfers`<br>GET `/v1/ops/collect/unclaimed`<br>GET `/v1/ops/older-accounts` |
| `developers.manage` | GET `/v1/ops/developers/alerts`<br>POST `/v1/ops/developers/alerts/{id}/handled`<br>GET `/v1/ops/developers/app-fees`<br>GET `/v1/ops/developers/app-fees/{appId}`<br>GET `/v1/ops/developers/apps`<br>GET `/v1/ops/developers/apps/{clientId}`<br>POST `/v1/ops/developers/apps/{clientId}/approve`<br>POST `/v1/ops/developers/apps/{clientId}/reject`<br>POST `/v1/ops/developers/apps/{clientId}/restore`<br>POST `/v1/ops/developers/apps/{clientId}/suspend`<br>GET `/v1/ops/developers/apps/{clientId}/url-check`<br>GET `/v1/ops/developers/keys`<br>POST `/v1/ops/developers/keys/{keyId}/revoke`<br>GET `/v1/ops/developers/limits`<br>POST `/v1/ops/developers/limits`<br>GET `/v1/ops/developers/overview` |
| `developers.view` | GET `/v1/ops/developers/alerts`<br>GET `/v1/ops/developers/app-fees`<br>GET `/v1/ops/developers/app-fees/{appId}`<br>GET `/v1/ops/developers/apps`<br>GET `/v1/ops/developers/apps/{clientId}`<br>GET `/v1/ops/developers/apps/{clientId}/url-check`<br>GET `/v1/ops/developers/keys`<br>GET `/v1/ops/developers/limits`<br>GET `/v1/ops/developers/overview` |
| `email.export` | GET `/v1/ops/email/export.csv`<br>GET `/v1/ops/email/messages`<br>GET `/v1/ops/email/series`<br>GET `/v1/ops/email/summary` |
| `email.read` | GET `/v1/ops/email/messages`<br>GET `/v1/ops/email/messages/{id}/content`<br>GET `/v1/ops/email/messages/{id}/timeline`<br>GET `/v1/ops/email/series`<br>GET `/v1/ops/email/summary` |
| `fees.manage` | GET `/v1/ops/card-costs`<br>POST `/v1/ops/card-costs`<br>GET `/v1/ops/collect-settings`<br>POST `/v1/ops/collect-settings`<br>POST `/v1/ops/developers/app-fees/cap`<br>POST `/v1/ops/developers/app-fees/sandbox`<br>POST `/v1/ops/developers/apps/{appId}/rate`<br>GET `/v1/ops/dollar-tips`<br>POST `/v1/ops/dollar-tips`<br>GET `/v1/ops/fee-waivers`<br>POST `/v1/ops/fee-waivers`<br>GET `/v1/ops/fee-waivers/businesses/{businessId}`<br>GET `/v1/ops/fee-waivers/organisations/{organisationId}`<br>GET `/v1/ops/fee-waivers/profiles/{profileId}`<br>GET `/v1/ops/giving/settings`<br>POST `/v1/ops/giving/settings`<br>POST `/v1/ops/pages/{profileId}/fee`<br>POST `/v1/ops/pages/{profileId}/fee-free`<br>GET `/v1/ops/pages/{profileId}/pricing`<br>GET `/v1/ops/plan-fees`<br>POST `/v1/ops/plan-fees` |
| `giving.fees` | GET `/v1/ops/giving/fees`<br>POST `/v1/ops/giving/fees`<br>GET `/v1/ops/giving/limits`<br>POST `/v1/ops/giving/limits`<br>POST `/v1/ops/giving/organisations/{organisationId}/fee` |
| `giving.manage` | GET `/v1/ops/giving/default-route`<br>POST `/v1/ops/giving/organisations/{id}/request-more`<br>POST `/v1/ops/giving/organisations/{id}/restore`<br>GET `/v1/ops/giving/organisations/{id}/route`<br>POST `/v1/ops/giving/organisations/{id}/route/direct-account/refresh`<br>POST `/v1/ops/giving/organisations/{id}/suspend`<br>POST `/v1/ops/giving/organisations/{id}/verify`<br>GET `/v1/ops/giving/organisations/{organisationId}/money` |
| `giving.route` | POST `/v1/ops/giving/default-route`<br>POST `/v1/ops/giving/organisations/{id}/route/direct-account`<br>POST `/v1/ops/giving/organisations/{id}/route/switch` |
| `issues.resolve` | POST `/v1/ops/business-notes/{tipId}/review`<br>POST `/v1/ops/issues/{id}/resolve` |
| `issues.view` | GET `/v1/ops/database-budget`<br>GET `/v1/ops/email/messages`<br>GET `/v1/ops/email/series`<br>GET `/v1/ops/email/summary`<br>GET `/v1/ops/issues`<br>GET `/v1/ops/issues/{id}`<br>POST `/v1/ops/issues/{id}/notes`<br>GET `/v1/ops/providers/mail`<br>POST `/v1/ops/providers/tests/confirm`<br>GET `/v1/ops/split-accounts`<br>POST `/v1/ops/split-accounts/read` |
| `market.edit` | POST `/v1/ops/market`<br>PATCH `/v1/ops/market/{id}`<br>POST `/v1/ops/market/{id}/archive` |
| `pages.plan` | POST `/v1/ops/pages/{handle}/handle-changes`<br>POST `/v1/ops/pages/{profileId}/plan`<br>GET `/v1/ops/pages/{profileId}/pro` |
| `pages.suspend` | GET `/v1/ops/pages/{profileId}/images/{image}`<br>POST `/v1/ops/pages/{profileId}/images/{image}/remove`<br>GET `/v1/ops/pages/{profileId}/studio-images/{imageId}`<br>POST `/v1/ops/pages/{profileId}/studio-images/{imageId}/remove`<br>POST `/v1/ops/pages/{profileId}/suspend`<br>POST `/v1/ops/pages/{profileId}/unsuspend` |
| `payments.recheck` | POST `/v1/ops/recheck` |
| `payments.repair` | POST `/v1/ops/bachs/account-recovery`<br>POST `/v1/ops/bachs/checkout-recovery`<br>POST `/v1/ops/bachs/fee-bearer-confirmation`<br>POST `/v1/ops/collect-transfers/pause`<br>POST `/v1/ops/collect-transfers/resume`<br>POST `/v1/ops/issues/{id}/reverse-tip`<br>GET `/v1/ops/pro/businesses/{businessId}/payments`<br>GET `/v1/ops/pro/pages/{profileId}/payments`<br>POST `/v1/ops/pro/purchases/{purchaseId}/refund`<br>GET `/v1/ops/tips/{tipId}/dollars`<br>GET `/v1/ops/tips/{tipId}/refund`<br>POST `/v1/ops/tips/{tipId}/refund`<br>POST `/v1/ops/tips/{tipId}/refund/absorb-gap`<br>POST `/v1/ops/tips/{tipId}/refund/return` |
| `payouts.resolve` | POST `/v1/ops/issues/{id}/payout-apply`<br>POST `/v1/ops/issues/{id}/payout-mark-failed`<br>POST `/v1/ops/issues/{id}/payout-read`<br>POST `/v1/ops/issues/{id}/payout-resume`<br>GET `/v1/ops/pages/{profileId}/withdrawal-freeze`<br>POST `/v1/ops/pages/{profileId}/withdrawal-freeze`<br>GET `/v1/ops/users/{id}/withdrawal-freeze`<br>POST `/v1/ops/users/{id}/withdrawal-freeze`<br>GET `/v1/ops/withdrawals-switch`<br>POST `/v1/ops/withdrawals-switch` |
| `private.view` | POST `/v1/ops/business-notes/{tipId}/reveal`<br>GET `/v1/ops/businesses/{id}/money`<br>GET `/v1/ops/businesses/{id}/money/partner`<br>POST `/v1/ops/businesses/{id}/reveal`<br>POST `/v1/ops/email/messages/{id}/reveal-recipient`<br>POST `/v1/ops/giving/organisations/{id}/documents/{docId}/open`<br>POST `/v1/ops/giving/organisations/{id}/reveal`<br>POST `/v1/ops/issues/{id}/reveal`<br>POST `/v1/ops/providers/suppressions/lookup`<br>GET `/v1/ops/users/{id}/money`<br>GET `/v1/ops/users/{id}/money/partner`<br>POST `/v1/ops/users/{id}/reveal` |
| `pro.price` | GET `/v1/ops/business-pro-price`<br>POST `/v1/ops/business-pro-price`<br>GET `/v1/ops/giving-pro-price`<br>POST `/v1/ops/giving-pro-price`<br>GET `/v1/ops/pro-price`<br>POST `/v1/ops/pro-price` |
| `providers.manage` | GET `/v1/ops/providers/mail`<br>POST `/v1/ops/providers/mail/{provider}/health/clear`<br>POST `/v1/ops/providers/mail/{provider}/test`<br>POST `/v1/ops/providers/mail/active`<br>POST `/v1/ops/providers/mail/failover`<br>POST `/v1/ops/providers/overrides`<br>POST `/v1/ops/providers/overrides/remove`<br>GET `/v1/ops/providers/payments/retire`<br>POST `/v1/ops/providers/suppressions/remove`<br>POST `/v1/ops/providers/tests/confirm` |
| `recoveries.cancel` | POST `/v1/ops/users/{userId}/cancel-recovery` |
| `recoveries.manage` | POST `/v1/ops/accounts/{userId}/email-recovery`<br>POST `/v1/ops/accounts/{userId}/end-sessions`<br>POST `/v1/ops/collect/name` |
| `referrals.manage` | POST `/v1/ops/referrals/attributions/{id}/exclude`<br>POST `/v1/ops/referrals/attributions/{id}/reassign`<br>POST `/v1/ops/referrals/brms`<br>POST `/v1/ops/referrals/brms/{userId}/code`<br>POST `/v1/ops/referrals/brms/{userId}/end`<br>POST `/v1/ops/referrals/codes/{codeId}/off`<br>POST `/v1/ops/referrals/flags/{flagId}/clear`<br>POST `/v1/ops/referrals/settings` |
| `referrals.view` | GET `/v1/ops/referrals/brms`<br>GET `/v1/ops/referrals/brms/{userId}/export.csv`<br>GET `/v1/ops/referrals/flags`<br>GET `/v1/ops/referrals/referrers/{userId}`<br>GET `/v1/ops/referrals/settings` |
| `search.view` | GET `/v1/ops/businesses`<br>GET `/v1/ops/businesses/{id}`<br>GET `/v1/ops/businesses/{id}/logo`<br>GET `/v1/ops/giving/gifts`<br>GET `/v1/ops/giving/organisations`<br>GET `/v1/ops/giving/organisations/{id}`<br>GET `/v1/ops/giving/overview`<br>GET `/v1/ops/giving/verifications`<br>GET `/v1/ops/search`<br>GET `/v1/ops/transactions`<br>GET `/v1/ops/transactions/{kind}/{id}`<br>GET `/v1/ops/users` |
| `staff.manage` | GET `/v1/ops/staff`<br>POST `/v1/ops/staff`<br>GET `/v1/ops/staff/{userId}/access`<br>PUT `/v1/ops/staff/{userId}/access`<br>POST `/v1/ops/staff/{userId}/remove`<br>POST `/v1/ops/staff/{userId}/resend-invitation`<br>POST `/v1/ops/staff/{userId}/reset-authenticator`<br>PUT `/v1/ops/staff/{userId}/role`<br>GET `/v1/ops/staff/roles`<br>POST `/v1/ops/staff/roles`<br>PATCH `/v1/ops/staff/roles/{roleId}`<br>POST `/v1/ops/staff/roles/{roleId}/delete`<br>POST `/v1/ops/staff/roles/{roleId}/impact` |
| `switches.manage` | GET `/v1/ops/switches`<br>POST `/v1/ops/switches/{key}`<br>POST `/v1/ops/switches/dashboard-preview/emails`<br>POST `/v1/ops/switches/dashboard-preview/emails/{id}/remove`<br>GET `/v1/ops/switches/dashboard-trial/feedback`<br>POST `/v1/ops/switches/dashboard-trial/people`<br>POST `/v1/ops/switches/dashboard-trial/people/{id}/move`<br>POST `/v1/ops/switches/dashboard-trial/people/{id}/remove`<br>POST `/v1/ops/switches/display/{key}` |
| `usernames.manage` | GET `/v1/ops/usernames`<br>POST `/v1/ops/usernames`<br>POST `/v1/ops/usernames/{name}/assign`<br>POST `/v1/ops/usernames/{name}/handover-link`<br>POST `/v1/ops/usernames/{name}/handover-link/cancel`<br>POST `/v1/ops/usernames/{name}/release`<br>POST `/v1/ops/usernames/{name}/take-back`<br>GET `/v1/ops/usernames/check/{name}`<br>POST `/v1/ops/usernames/handover-accounts`<br>POST `/v1/ops/usernames/take-backs/{id}/cancel` |

<!-- /generated:permissions -->
<!-- prettier-ignore-end -->

## Every route

<!-- prettier-ignore-start -->
<!-- generated:routes -->

#### Anyone (no sign-in)

| Method | Path | Needs CSRF check | Rate limit | Pretend only |
| --- | --- | --- | --- | --- |
| GET | `/health` | n/a (read) | – | – |
| GET | `/health/backups` | n/a (read) | – | – |
| GET | `/health/live` | n/a (read) | – | – |
| GET | `/health/payments` | n/a (read) | – | – |
| GET | `/health/ready` | n/a (read) | – | – |
| GET | `/health/release` | n/a (read) | – | – |
| GET | `/v1/app-logos/{file}` | n/a (read) | – | – |
| POST | `/v1/auth/code` | yes | `auth_sign_in_code` | – |
| POST | `/v1/auth/email-recovery/confirm` | yes | `auth_verify` | – |
| POST | `/v1/auth/email-recovery/propose` | yes | `auth_verify` | – |
| POST | `/v1/auth/email-recovery/start` | yes | `auth_code` | – |
| POST | `/v1/auth/email/confirm` | yes | `auth_verify` | – |
| POST | `/v1/auth/recover` | yes | `auth_code` | – |
| POST | `/v1/auth/recover/code` | yes | `auth_code` | – |
| POST | `/v1/auth/recover/complete` | yes | `auth_verify` | – |
| POST | `/v1/auth/verify` | yes | `auth_verify` | – |
| GET | `/v1/avatars/{profileId}/{file}` | n/a (read) | – | – |
| GET | `/v1/b/{business}` | n/a (read) | – | – |
| GET | `/v1/b/{business}/{location}` | n/a (read) | – | – |
| GET | `/v1/b/{business}/{location}/{handle}` | n/a (read) | – | – |
| GET | `/v1/b/{business}/people` | n/a (read) | `business_public` | – |
| GET | `/v1/business-covers/{businessId}/{file}` | n/a (read) | – | – |
| GET | `/v1/business-logos/{businessId}/{file}` | n/a (read) | – | – |
| GET | `/v1/changelog/developers` | n/a (read) | `changelog_feed` | – |
| GET | `/v1/covers/{profileId}/{file}` | n/a (read) | – | – |
| GET | `/v1/dashboard-preview` | n/a (read) | `dashboard_preview` | – |
| GET | `/v1/dashboard-trial` | n/a (read) | `dashboard_trial` | – |
| GET | `/v1/dev/inbox` | n/a (read) | – | yes |
| POST | `/v1/dev/jobs/weekly-report` | – | – | yes |
| POST | `/v1/diagnostics/trace-probe` | – | – | yes |
| GET | `/v1/diagnostics/trace-probe/{jobId}` | n/a (read) | – | yes |
| POST | `/v1/events` | – | `analytics` | – |
| POST | `/v1/gifts` | – | `gift_start` | – |
| GET | `/v1/gifts/{giftId}/receipt` | n/a (read) | – | – |
| GET | `/v1/give/{org}` | n/a (read) | – | – |
| GET | `/v1/give/{org}/{a}` | n/a (read) | – | – |
| GET | `/v1/give/{org}/{a}/{b}` | n/a (read) | – | – |
| GET | `/v1/giving-images/{organisationId}/{kind}/{file}` | n/a (read) | – | – |
| GET | `/v1/handles/{handle}/availability` | n/a (read) | `handles` | – |
| POST | `/v1/handles/claim-link/preview` | – | `username_claims` | – |
| GET | `/v1/hosted-checkouts/{id}` | n/a (read) | `hosted_checkouts` | – |
| POST | `/v1/hosted-checkouts/{id}/pay` | – | `intents` | – |
| GET | `/v1/mail/unsubscribe` | n/a (read) | – | – |
| POST | `/v1/mail/unsubscribe` | – | `unsubscribe` | – |
| GET | `/v1/mock-provider/accounts/{reference}` | n/a (read) | – | yes |
| POST | `/v1/mock-provider/accounts/{reference}` | – | – | yes |
| POST | `/v1/mock-provider/browser/cancel` | – | – | yes |
| POST | `/v1/mock-provider/browser/confirm` | – | – | yes |
| POST | `/v1/mock-provider/browser/email` | – | – | yes |
| GET | `/v1/mock-provider/browser/frame` | n/a (read) | – | yes |
| POST | `/v1/mock-provider/browser/read` | – | – | yes |
| GET | `/v1/mock-provider/browser/script.js` | n/a (read) | – | yes |
| POST | `/v1/mock-provider/browser/verify` | – | – | yes |
| GET | `/v1/mock-provider/checkout/{reference}` | n/a (read) | – | yes |
| POST | `/v1/mock-provider/checkout/{reference}` | – | – | yes |
| GET | `/v1/oauth/authorize/check` | n/a (read) | `oauth_authorize` | – |
| GET | `/v1/place-photos/{locationId}/{file}` | n/a (read) | – | – |
| GET | `/v1/plan-fees` | n/a (read) | `plan_fees` | – |
| GET | `/v1/pro/business-price` | n/a (read) | – | – |
| GET | `/v1/pro/price` | n/a (read) | – | – |
| GET | `/v1/profiles/{handle}` | n/a (read) | – | – |
| GET | `/v1/profiles/{handle}/campaigns/{slug}` | n/a (read) | – | – |
| POST | `/v1/profiles/{handle}/report` | – | `reports` | – |
| GET | `/v1/qr-art/previews/{file}` | n/a (read) | – | – |
| POST | `/v1/referrals/check` | yes | `referrals` | – |
| GET | `/v1/referrals/config` | n/a (read) | `referral_config` | – |
| POST | `/v1/referrals/forget` | yes | `referral_pending` | – |
| POST | `/v1/referrals/pending` | yes | `referral_pending` | – |
| GET | `/v1/referrals/r/{code}` | n/a (read) | `referral_visits (page loads only)` | – |
| POST | `/v1/referrals/visit` | yes | `referral_visits` | – |
| GET | `/v1/report-links/{link}` | n/a (read) | `report_links` | – |
| POST | `/v1/report-links/{link}/code` | yes | `auth_code` | – |
| POST | `/v1/report-links/{link}/open` | yes | `auth_verify` | – |
| GET | `/v1/report-links/{link}/report.pdf` | n/a (read) | `report_link_files` | – |
| GET | `/v1/studio-images/{profileId}/{imageId}/{version}/{file}` | n/a (read) | – | – |
| GET | `/v1/test-checkouts/{id}` | n/a (read) | `test_checkouts` | – |
| POST | `/v1/test-checkouts/{id}` | – | `test_checkouts` | – |
| POST | `/v1/tip-intents` | – | `intents` | – |
| GET | `/v1/tip-invites` | n/a (read) | `tip_invites_read` | – |
| POST | `/v1/tip-invites` | yes | `tip_invites_make` | – |
| POST | `/v1/tip-invites/{id}/cancel` | yes | `tip_invites_act` | – |
| POST | `/v1/tip-invites/{id}/email` | yes | `tip_invites_act` | – |
| POST | `/v1/tip-invites/join` | yes | `tip_invites_act` | – |
| POST | `/v1/tip-invites/open` | yes | `tip_invites_read` | – |
| POST | `/v1/tip-invites/report` | yes | `tip_invites_act` | – |
| POST | `/v1/tip-quotes` | – | `quotes` | – |
| POST | `/v1/vitals` | – | `analytics` | – |

#### Holder of the tip’s status token

| Method | Path | Needs CSRF check | Rate limit | Pretend only |
| --- | --- | --- | --- | --- |
| GET | `/v1/gifts/{giftId}/payment` | n/a (read) | – | – |
| POST | `/v1/gifts/{giftId}/payment` | – | – | – |
| POST | `/v1/tips/{tipId}/business-note` | – | `business_note` | – |
| GET | `/v1/tips/{tipId}/events` | n/a (read) | `live_connect` | – |
| GET | `/v1/tips/{tipId}/payment` | n/a (read) | – | – |
| POST | `/v1/tips/{tipId}/payment` | – | – | – |
| POST | `/v1/tips/{tipId}/recognition/stop` | – | – | – |
| GET | `/v1/tips/{tipId}/status` | n/a (read) | – | – |

#### The payment provider (signed request body)

| Method | Path | Needs CSRF check | Rate limit | Pretend only |
| --- | --- | --- | --- | --- |
| POST | `/v1/webhooks/bachs` | – | – | yes |
| POST | `/v1/webhooks/mail/{provider}` | – | – | – |
| POST | `/v1/webhooks/mock` | – | – | yes |

#### The release check (bearer token; test copies only)

| Method | Path | Needs CSRF check | Rate limit | Pretend only |
| --- | --- | --- | --- | --- |
| POST | `/v1/release/runs` | – | – | – |
| POST | `/v1/release/runs/{id}/finish` | – | – | – |

#### CI, for the changelog (signed request body)

| Method | Path | Needs CSRF check | Rate limit | Pretend only |
| --- | --- | --- | --- | --- |
| POST | `/v1/webhooks/changelog/drafts` | – | `changelog_ingest` | – |
| POST | `/v1/webhooks/changelog/pending` | – | `changelog_ingest` | – |
| POST | `/v1/webhooks/changelog/releases` | – | `changelog_ingest` | – |

#### Signed-in recipient (their own page and data only)

| Method | Path | Needs CSRF check | Rate limit | Pretend only |
| --- | --- | --- | --- | --- |
| POST | `/v1/auth/sign-out` | yes | – | – |
| GET | `/v1/giving/organisations/{organisationId}/settlement` | n/a (read) | – | – |
| GET | `/v1/giving/organisations/{organisationId}/settlement/bank` | n/a (read) | – | – |
| PUT | `/v1/giving/organisations/{organisationId}/settlement/bank` | yes | `auth_verify` | – |
| POST | `/v1/giving/organisations/{organisationId}/settlement/bank/code` | yes | `auth_code` | – |
| POST | `/v1/giving/organisations/{organisationId}/settlement/bank/resolve` | yes | `bank_resolve` | – |
| GET | `/v1/giving/organisations/{organisationId}/settlement/paid-out` | n/a (read) | – | – |
| GET | `/v1/giving/organisations/{organisationId}/settlement/quote` | n/a (read) | – | – |
| GET | `/v1/giving/organisations/{organisationId}/settlement/withdrawals` | n/a (read) | – | – |
| POST | `/v1/giving/organisations/{organisationId}/settlement/withdrawals` | yes | `auth_verify` | – |
| POST | `/v1/giving/organisations/{organisationId}/settlement/withdrawals/code` | yes | `auth_code` | – |
| DELETE | `/v1/me/account` | yes | `auth_verify` | – |
| GET | `/v1/me/account` | n/a (read) | – | – |
| POST | `/v1/me/account-reset/confirm` | yes | `auth_verify` | – |
| POST | `/v1/me/account-reset/decline` | yes | `auth_verify` | – |
| POST | `/v1/me/account-reset/preview` | yes | `auth_verify` | – |
| POST | `/v1/me/account/close-code` | yes | `auth_code` | – |
| GET | `/v1/me/activity` | n/a (read) | – | – |
| DELETE | `/v1/me/avatar` | yes | – | – |
| PUT | `/v1/me/avatar` | yes | `avatars` | – |
| GET | `/v1/me/browser-lock` | n/a (read) | – | – |
| PUT | `/v1/me/browser-lock` | yes | – | – |
| POST | `/v1/me/browser-lock/active` | yes | – | – |
| POST | `/v1/me/browser-lock/code` | yes | `auth_code` | – |
| POST | `/v1/me/browser-lock/open` | yes | – | – |
| GET | `/v1/me/business-roles` | n/a (read) | – | – |
| POST | `/v1/me/businesses` | yes | `business_apply` | – |
| GET | `/v1/me/businesses/{businessId}/balance` | n/a (read) | – | – |
| POST | `/v1/me/businesses/{businessId}/payout-account` | yes | `intents` | – |
| GET | `/v1/me/businesses/{businessId}/payout-destination` | n/a (read) | – | – |
| PUT | `/v1/me/businesses/{businessId}/payout-destination` | yes | `auth_verify` | – |
| POST | `/v1/me/businesses/{businessId}/payout-destination/code` | yes | `auth_code` | – |
| POST | `/v1/me/businesses/{businessId}/payout-destination/resolve` | yes | `bank_resolve` | – |
| GET | `/v1/me/businesses/{businessId}/withdrawal-quote` | n/a (read) | – | – |
| GET | `/v1/me/businesses/{businessId}/withdrawals` | n/a (read) | – | – |
| POST | `/v1/me/businesses/{businessId}/withdrawals` | yes | – | – |
| GET | `/v1/me/businesses/{id}` | n/a (read) | – | – |
| PATCH | `/v1/me/businesses/{id}` | yes | – | – |
| GET | `/v1/me/businesses/{id}/codes` | n/a (read) | – | – |
| PUT | `/v1/me/businesses/{id}/free-limits` | yes | – | – |
| GET | `/v1/me/businesses/{id}/insights` | n/a (read) | – | – |
| GET | `/v1/me/businesses/{id}/invitations` | n/a (read) | – | – |
| POST | `/v1/me/businesses/{id}/invitations` | yes | `handles` | – |
| POST | `/v1/me/businesses/{id}/invitations/{invitationId}/revoke` | yes | – | – |
| POST | `/v1/me/businesses/{id}/invitations/owner-code` | yes | `auth_code` | – |
| GET | `/v1/me/businesses/{id}/invitees` | n/a (read) | `handles` | – |
| POST | `/v1/me/businesses/{id}/locations` | yes | – | – |
| PATCH | `/v1/me/businesses/{id}/locations/{locationId}` | yes | – | – |
| POST | `/v1/me/businesses/{id}/locations/{locationId}/close` | yes | – | – |
| DELETE | `/v1/me/businesses/{id}/logo` | yes | – | – |
| GET | `/v1/me/businesses/{id}/logo` | n/a (read) | – | – |
| PUT | `/v1/me/businesses/{id}/logo` | yes | `avatars` | – |
| GET | `/v1/me/businesses/{id}/look` | n/a (read) | – | – |
| PUT | `/v1/me/businesses/{id}/look` | yes | – | – |
| DELETE | `/v1/me/businesses/{id}/look/cover` | yes | – | – |
| GET | `/v1/me/businesses/{id}/look/cover` | n/a (read) | – | – |
| PUT | `/v1/me/businesses/{id}/look/cover` | yes | `avatars` | – |
| PUT | `/v1/me/businesses/{id}/look/places/{locationId}/hours` | yes | – | – |
| DELETE | `/v1/me/businesses/{id}/look/places/{locationId}/photo` | yes | – | – |
| GET | `/v1/me/businesses/{id}/look/places/{locationId}/photo` | n/a (read) | – | – |
| PUT | `/v1/me/businesses/{id}/look/places/{locationId}/photo` | yes | `avatars` | – |
| GET | `/v1/me/businesses/{id}/managers` | n/a (read) | – | – |
| POST | `/v1/me/businesses/{id}/managers/{managerId}/remove` | yes | – | – |
| GET | `/v1/me/businesses/{id}/members` | n/a (read) | – | – |
| POST | `/v1/me/businesses/{id}/members/{memberId}/remove` | yes | – | – |
| POST | `/v1/me/businesses/{id}/members/{memberId}/shift/end` | yes | – | – |
| POST | `/v1/me/businesses/{id}/members/{memberId}/shift/start` | yes | – | – |
| POST | `/v1/me/businesses/{id}/name-changes` | yes | `handles` | – |
| POST | `/v1/me/businesses/{id}/name-changes/{changeId}/cancel` | yes | – | – |
| GET | `/v1/me/businesses/{id}/notes` | n/a (read) | – | – |
| POST | `/v1/me/businesses/{id}/notes/{tipId}/report` | yes | – | – |
| GET | `/v1/me/businesses/{id}/pro` | n/a (read) | – | – |
| POST | `/v1/me/businesses/{id}/pro/auto-renew/off` | yes | – | – |
| POST | `/v1/me/businesses/{id}/pro/purchases` | yes | – | – |
| GET | `/v1/me/businesses/{id}/pro/purchases/{purchaseId}` | n/a (read) | – | – |
| GET | `/v1/me/businesses/{id}/report` | n/a (read) | – | – |
| GET | `/v1/me/businesses/{id}/report.pdf` | n/a (read) | `business_report_files` | – |
| GET | `/v1/me/businesses/{id}/report.xlsx` | n/a (read) | `business_report_files` | – |
| DELETE | `/v1/me/businesses/{id}/report/accountant` | yes | – | – |
| PUT | `/v1/me/businesses/{id}/report/accountant` | yes | `auth_code` | – |
| PATCH | `/v1/me/businesses/{id}/report/email` | yes | – | – |
| GET | `/v1/me/businesses/{id}/shares` | n/a (read) | – | – |
| POST | `/v1/me/businesses/{id}/shares` | yes | – | – |
| POST | `/v1/me/businesses/{id}/shares/{agreementId}/accept` | yes | – | – |
| POST | `/v1/me/businesses/{id}/shares/{agreementId}/decline` | yes | – | – |
| POST | `/v1/me/businesses/{id}/verified-seen` | yes | – | – |
| GET | `/v1/me/businesses/{id}/week` | n/a (read) | – | – |
| GET | `/v1/me/campaigns` | n/a (read) | – | – |
| POST | `/v1/me/campaigns` | yes | – | – |
| GET | `/v1/me/campaigns/{id}` | n/a (read) | – | – |
| PATCH | `/v1/me/campaigns/{id}` | yes | – | – |
| PUT | `/v1/me/campaigns/{id}/page` | yes | – | – |
| POST | `/v1/me/campaigns/{id}/stop` | yes | – | – |
| GET | `/v1/me/collect` | n/a (read) | `bank_read` | – |
| POST | `/v1/me/collect/bank` | yes | `auth_verify` | – |
| POST | `/v1/me/collect/bank/lookup` | yes | `bank_resolve` | – |
| GET | `/v1/me/collect/move` | n/a (read) | `bank_read` | – |
| GET | `/v1/me/connected-apps` | n/a (read) | – | – |
| POST | `/v1/me/connected-apps/{grant}/remove` | yes | `developer_apps` | – |
| POST | `/v1/me/connected-apps/{grant}/revoke` | yes | `developer_apps` | – |
| DELETE | `/v1/me/cover` | yes | – | – |
| GET | `/v1/me/cover` | n/a (read) | – | – |
| PUT | `/v1/me/cover` | yes | `avatars` | – |
| PUT | `/v1/me/cover-design` | yes | `cover_designs` | – |
| GET | `/v1/me/cover/{version}/{file}` | n/a (read) | – | – |
| GET | `/v1/me/dashboard` | n/a (read) | – | – |
| GET | `/v1/me/dashboard-preview` | n/a (read) | – | – |
| PUT | `/v1/me/dashboard-preview` | yes | – | – |
| PUT | `/v1/me/dashboard-trial` | yes | – | – |
| POST | `/v1/me/dashboard-trial/answers` | yes | – | – |
| GET | `/v1/me/dashboard-trial/app` | n/a (read) | – | – |
| POST | `/v1/me/dashboard-trial/not-now` | yes | – | – |
| POST | `/v1/me/dashboard-trial/shown` | yes | – | – |
| GET | `/v1/me/developer/apps` | n/a (read) | – | – |
| POST | `/v1/me/developer/apps` | yes | `developer_apps` | – |
| DELETE | `/v1/me/developer/apps/{clientId}` | yes | `developer_apps` | – |
| GET | `/v1/me/developer/apps/{clientId}` | n/a (read) | – | – |
| PATCH | `/v1/me/developer/apps/{clientId}` | yes | `developer_apps` | – |
| GET | `/v1/me/developer/apps/{clientId}/earnings` | n/a (read) | – | – |
| GET | `/v1/me/developer/apps/{clientId}/earnings/fees` | n/a (read) | – | – |
| GET | `/v1/me/developer/apps/{clientId}/earnings/fees.csv` | n/a (read) | – | – |
| POST | `/v1/me/developer/apps/{clientId}/earnings/withdrawals` | yes | – | – |
| POST | `/v1/me/developer/apps/{clientId}/review` | yes | `developer_apps` | – |
| POST | `/v1/me/developer/apps/{clientId}/roll-secret` | yes | `developer_apps` | – |
| PUT | `/v1/me/developer/apps/logo` | yes | `avatars` | – |
| GET | `/v1/me/developer/keys` | n/a (read) | – | – |
| POST | `/v1/me/developer/keys` | yes | `developer_keys` | – |
| DELETE | `/v1/me/developer/keys/{id}` | yes | – | – |
| POST | `/v1/me/developer/keys/{id}/roll` | yes | `developer_keys` | – |
| POST | `/v1/me/developer/keys/code` | yes | `auth_code` | – |
| GET | `/v1/me/developer/overview` | n/a (read) | – | – |
| GET | `/v1/me/developer/requests` | n/a (read) | – | – |
| GET | `/v1/me/developer/requests/summary` | n/a (read) | – | – |
| GET | `/v1/me/developer/usage` | n/a (read) | – | – |
| GET | `/v1/me/developer/webhook-endpoints` | n/a (read) | – | – |
| POST | `/v1/me/developer/webhook-endpoints` | yes | – | – |
| DELETE | `/v1/me/developer/webhook-endpoints/{id}` | yes | – | – |
| PATCH | `/v1/me/developer/webhook-endpoints/{id}` | yes | – | – |
| GET | `/v1/me/developer/webhook-endpoints/{id}/deliveries` | n/a (read) | – | – |
| POST | `/v1/me/developer/webhook-endpoints/{id}/deliveries/{deliveryId}/resend` | yes | `developer_test_events` | – |
| POST | `/v1/me/developer/webhook-endpoints/{id}/roll-secret` | yes | – | – |
| POST | `/v1/me/developer/webhook-endpoints/{id}/test-event` | yes | `developer_test_events` | – |
| GET | `/v1/me/earnings` | n/a (read) | – | – |
| GET | `/v1/me/earnings/figures` | n/a (read) | – | – |
| GET | `/v1/me/earnings/period` | n/a (read) | – | – |
| GET | `/v1/me/earnings/trend` | n/a (read) | – | – |
| POST | `/v1/me/email` | yes | `auth_code` | – |
| GET | `/v1/me/email-recoveries` | n/a (read) | – | – |
| POST | `/v1/me/email/code` | yes | `auth_code` | – |
| POST | `/v1/me/email/confirm` | yes | `auth_verify` | – |
| GET | `/v1/me/events` | n/a (read) | `live_connect` | – |
| GET | `/v1/me/exports/tips.csv` | n/a (read) | – | – |
| GET | `/v1/me/exports/work.csv` | n/a (read) | – | – |
| GET | `/v1/me/giving-roles` | n/a (read) | – | – |
| POST | `/v1/me/giving/invitations/accept` | yes | `handles` | – |
| POST | `/v1/me/giving/invitations/decline` | yes | `handles` | – |
| POST | `/v1/me/giving/organisations` | yes | `giving_apply` | – |
| GET | `/v1/me/giving/organisations/{id}` | n/a (read) | – | – |
| PATCH | `/v1/me/giving/organisations/{id}` | yes | – | – |
| GET | `/v1/me/giving/organisations/{id}/admins` | n/a (read) | – | – |
| PUT | `/v1/me/giving/organisations/{id}/admins/{adminId}/may-withdraw` | yes | – | – |
| POST | `/v1/me/giving/organisations/{id}/admins/{adminId}/remove` | yes | – | – |
| GET | `/v1/me/giving/organisations/{id}/audit` | n/a (read) | – | – |
| GET | `/v1/me/giving/organisations/{id}/branches` | n/a (read) | – | – |
| POST | `/v1/me/giving/organisations/{id}/branches` | yes | – | – |
| PUT | `/v1/me/giving/organisations/{id}/branches-on` | yes | – | – |
| PATCH | `/v1/me/giving/organisations/{id}/branches/{branchId}` | yes | – | – |
| POST | `/v1/me/giving/organisations/{id}/branches/{branchId}/close` | yes | – | – |
| GET | `/v1/me/giving/organisations/{id}/categories` | n/a (read) | – | – |
| POST | `/v1/me/giving/organisations/{id}/categories` | yes | – | – |
| DELETE | `/v1/me/giving/organisations/{id}/categories/{categoryId}` | yes | – | – |
| PATCH | `/v1/me/giving/organisations/{id}/categories/{categoryId}` | yes | – | – |
| POST | `/v1/me/giving/organisations/{id}/categories/{categoryId}/archive` | yes | – | – |
| PUT | `/v1/me/giving/organisations/{id}/categories/order` | yes | – | – |
| GET | `/v1/me/giving/organisations/{id}/cover` | n/a (read) | – | – |
| PUT | `/v1/me/giving/organisations/{id}/cover` | yes | `avatars` | – |
| GET | `/v1/me/giving/organisations/{id}/gifts` | n/a (read) | – | – |
| GET | `/v1/me/giving/organisations/{id}/gifts.csv` | n/a (read) | `giving_reports` | – |
| GET | `/v1/me/giving/organisations/{id}/gifts/{giftId}` | n/a (read) | – | – |
| GET | `/v1/me/giving/organisations/{id}/gifts/{giftId}/receipt` | n/a (read) | – | – |
| GET | `/v1/me/giving/organisations/{id}/invitations` | n/a (read) | – | – |
| POST | `/v1/me/giving/organisations/{id}/invitations` | yes | `handles` | – |
| POST | `/v1/me/giving/organisations/{id}/invitations/{invitationId}/revoke` | yes | – | – |
| GET | `/v1/me/giving/organisations/{id}/logo` | n/a (read) | – | – |
| PUT | `/v1/me/giving/organisations/{id}/logo` | yes | `avatars` | – |
| PATCH | `/v1/me/giving/organisations/{id}/look` | yes | – | – |
| GET | `/v1/me/giving/organisations/{id}/overview` | n/a (read) | – | – |
| GET | `/v1/me/giving/organisations/{id}/pro` | n/a (read) | – | – |
| GET | `/v1/me/giving/organisations/{id}/pro/keep` | n/a (read) | – | – |
| POST | `/v1/me/giving/organisations/{id}/pro/keep` | yes | – | – |
| POST | `/v1/me/giving/organisations/{id}/pro/purchases` | yes | – | – |
| GET | `/v1/me/giving/organisations/{id}/reports/{file}` | n/a (read) | `giving_reports` | – |
| GET | `/v1/me/giving/organisations/{id}/route` | n/a (read) | – | – |
| POST | `/v1/me/giving/organisations/{id}/route/direct-account` | yes | `intents` | – |
| POST | `/v1/me/giving/organisations/{id}/route/direct-account/refresh` | yes | – | – |
| GET | `/v1/me/giving/organisations/{id}/verification` | n/a (read) | – | – |
| PUT | `/v1/me/giving/organisations/{id}/verification` | yes | – | – |
| POST | `/v1/me/giving/organisations/{id}/verification/documents` | yes | `avatars` | – |
| GET | `/v1/me/giving/organisations/{id}/verification/documents/{docId}` | n/a (read) | `giving_document_read` | – |
| POST | `/v1/me/giving/organisations/{id}/verification/submit` | yes | – | – |
| PUT | `/v1/me/handle` | yes | – | – |
| POST | `/v1/me/handle/take-back/{id}/seen` | yes | – | – |
| PUT | `/v1/me/links` | yes | – | – |
| GET | `/v1/me/moments` | n/a (read) | – | – |
| DELETE | `/v1/me/moments/{id}/share` | yes | – | – |
| POST | `/v1/me/moments/{id}/share` | yes | – | – |
| GET | `/v1/me/notification-preferences` | n/a (read) | – | – |
| PUT | `/v1/me/notification-preferences` | yes | – | – |
| GET | `/v1/me/notifications` | n/a (read) | – | – |
| POST | `/v1/me/notifications/read` | yes | – | – |
| POST | `/v1/me/page` | yes | – | – |
| PUT | `/v1/me/page/state` | yes | – | – |
| GET | `/v1/me/payment-account` | n/a (read) | – | – |
| POST | `/v1/me/payment-account/onboarding` | yes | `intents` | – |
| GET | `/v1/me/payout-destination` | n/a (read) | `bank_read` | – |
| PUT | `/v1/me/payout-destination` | yes | `auth_verify` | – |
| POST | `/v1/me/payout-destination/code` | yes | `auth_code` | – |
| POST | `/v1/me/payout-destination/resolve` | yes | `bank_resolve` | – |
| PUT | `/v1/me/phone` | yes | `auth_verify` | – |
| DELETE | `/v1/me/phone-alerts` | yes | – | – |
| GET | `/v1/me/phone-alerts` | n/a (read) | – | – |
| PUT | `/v1/me/phone-alerts` | yes | – | – |
| POST | `/v1/me/phone/code` | yes | `auth_code` | – |
| GET | `/v1/me/pro` | n/a (read) | – | – |
| POST | `/v1/me/pro/auto-renew/off` | yes | – | – |
| POST | `/v1/me/pro/purchases` | yes | – | – |
| GET | `/v1/me/pro/purchases/{purchaseId}` | n/a (read) | – | – |
| POST | `/v1/me/pro/store-purchases` | yes | – | – |
| GET | `/v1/me/profile` | n/a (read) | – | – |
| PATCH | `/v1/me/profile` | yes | – | – |
| GET | `/v1/me/qr-art` | n/a (read) | `qr_art` | – |
| GET | `/v1/me/qr-art/{file}` | n/a (read) | `qr_art` | – |
| GET | `/v1/me/qr-art/thumbs/{file}` | n/a (read) | `qr_thumb` | – |
| GET | `/v1/me/recaps` | n/a (read) | – | – |
| GET | `/v1/me/recaps/{month}` | n/a (read) | – | – |
| GET | `/v1/me/recovery` | n/a (read) | – | – |
| GET | `/v1/me/recovery-email` | n/a (read) | – | – |
| POST | `/v1/me/recovery-email` | yes | `auth_verify` | – |
| POST | `/v1/me/recovery-email/change-code` | yes | `auth_code` | – |
| POST | `/v1/me/recovery-email/code` | yes | `auth_code` | – |
| POST | `/v1/me/recovery-email/remove` | yes | `auth_verify` | – |
| POST | `/v1/me/recovery/cancel` | yes | – | – |
| GET | `/v1/me/reports` | n/a (read) | – | – |
| GET | `/v1/me/reports/{week}` | n/a (read) | – | – |
| GET | `/v1/me/sessions` | n/a (read) | – | – |
| DELETE | `/v1/me/sessions/{id}` | yes | – | – |
| POST | `/v1/me/sessions/sign-out-others` | yes | – | – |
| GET | `/v1/me/studio` | n/a (read) | – | – |
| GET | `/v1/me/studio-cover/{version}/{file}` | n/a (read) | – | – |
| GET | `/v1/me/studio-images/{imageId}/{version}/{file}` | n/a (read) | – | – |
| DELETE | `/v1/me/studio/cover` | yes | `studio_drafts` | – |
| PUT | `/v1/me/studio/cover` | yes | `avatars` | – |
| PUT | `/v1/me/studio/cover-design` | yes | `cover_designs` | – |
| POST | `/v1/me/studio/cover/remove` | yes | `studio_drafts` | – |
| DELETE | `/v1/me/studio/draft` | yes | `studio_drafts` | – |
| PUT | `/v1/me/studio/draft` | yes | `studio_drafts` | – |
| POST | `/v1/me/studio/images` | yes | `avatars` | – |
| PUT | `/v1/me/studio/images/{imageId}/focus` | yes | `avatars` | – |
| POST | `/v1/me/studio/publish` | yes | `studio_drafts` | – |
| GET | `/v1/me/suggestions` | n/a (read) | – | – |
| POST | `/v1/me/suggestions/not-now` | yes | – | – |
| POST | `/v1/me/suggestions/style-tries` | yes | – | – |
| GET | `/v1/me/support` | n/a (read) | – | – |
| POST | `/v1/me/support` | yes | – | – |
| PUT | `/v1/me/thanks` | yes | – | – |
| PUT | `/v1/me/tip-amounts` | yes | – | – |
| GET | `/v1/me/tip-totals` | n/a (read) | – | – |
| GET | `/v1/me/tips` | n/a (read) | – | – |
| GET | `/v1/me/tips/{tipId}` | n/a (read) | – | – |
| POST | `/v1/me/tips/{tipId}/message/hide` | yes | – | – |
| POST | `/v1/me/tips/{tipId}/message/report` | yes | – | – |
| POST | `/v1/me/username-claim` | yes | `username_claims` | – |
| GET | `/v1/me/visits-today` | n/a (read) | – | – |
| GET | `/v1/me/whats-new` | n/a (read) | – | – |
| POST | `/v1/me/whats-new/seen` | yes | – | – |
| GET | `/v1/me/whats-new/status` | n/a (read) | – | – |
| GET | `/v1/me/withdrawal-pin` | n/a (read) | – | – |
| PUT | `/v1/me/withdrawal-pin` | yes | `auth_verify` | – |
| POST | `/v1/me/withdrawal-pin/code` | yes | `auth_code` | – |
| GET | `/v1/me/withdrawal-quote` | n/a (read) | – | – |
| GET | `/v1/me/withdrawals` | n/a (read) | – | – |
| POST | `/v1/me/withdrawals` | yes | – | – |
| GET | `/v1/me/work` | n/a (read) | – | – |
| PATCH | `/v1/me/work/{memberId}` | yes | – | – |
| POST | `/v1/me/work/{memberId}/leave` | yes | – | – |
| POST | `/v1/me/work/{memberId}/report-business` | yes | `business_report` | – |
| PATCH | `/v1/me/work/{memberId}/share-amounts` | yes | – | – |
| POST | `/v1/me/work/{memberId}/shift/end` | yes | – | – |
| POST | `/v1/me/work/{memberId}/shift/start` | yes | – | – |
| PUT | `/v1/me/work/invitation-blocks/{businessId}` | yes | – | – |
| GET | `/v1/me/work/invitations` | n/a (read) | – | – |
| POST | `/v1/me/work/invitations/accept` | yes | – | – |
| POST | `/v1/me/work/invitations/decline` | yes | – | – |
| POST | `/v1/me/work/invitations/preview` | yes | – | – |
| GET | `/v1/me/work/notes` | n/a (read) | – | – |
| POST | `/v1/me/work/notes/{tipId}/report` | yes | – | – |
| GET | `/v1/me/work/shared` | n/a (read) | – | – |
| GET | `/v1/me/work/shares` | n/a (read) | – | – |
| POST | `/v1/me/work/shares/{agreementId}/accept` | yes | – | – |
| POST | `/v1/me/work/shares/{agreementId}/counter` | yes | – | – |
| POST | `/v1/me/work/shares/{agreementId}/decline` | yes | – | – |
| POST | `/v1/oauth/authorize/decide` | yes | `oauth_authorize` | – |
| GET | `/v1/payout-banks` | n/a (read) | `bank_list` | – |
| GET | `/v1/referrals/me` | n/a (read) | `referral_me` | – |

#### Signed-in staff, before an admin grant

| Method | Path | Needs CSRF check | Rate limit | Pretend only |
| --- | --- | --- | --- | --- |
| POST | `/v1/ops/decline` | yes | `auth_verify` | – |
| POST | `/v1/ops/enrol` | yes | `auth_verify` | – |
| POST | `/v1/ops/enrol/confirm` | yes | `auth_verify` | – |
| POST | `/v1/ops/grant` | yes | `ops_code` | – |
| GET | `/v1/ops/me` | n/a (read) | – | – |
| POST | `/v1/ops/sign-out` | yes | – | – |

#### Staff with a live admin grant and the permission

| Method | Path | Permission | Needs CSRF check | Rate limit | Pretend only |
| --- | --- | --- | --- | --- | --- |
| POST | `/v1/ops/accounts/{userId}/email-recovery` | `recoveries.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/accounts/{userId}/end-sessions` | `recoveries.manage` | yes | – | – |
| GET | `/v1/ops/announcements` | `announcements.send` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/announcements` | `announcements.send` | yes | `ops_request` | – |
| GET | `/v1/ops/announcements/{id}` | `announcements.send` | n/a (read) | `ops_read` | – |
| PUT | `/v1/ops/announcements/{id}` | `announcements.send` | yes | `ops_request` | – |
| POST | `/v1/ops/announcements/{id}/cancel` | `announcements.send` | yes | `ops_request` | – |
| POST | `/v1/ops/announcements/{id}/send` | `announcements.send` | yes | `ops_request` | – |
| POST | `/v1/ops/announcements/{id}/test` | `announcements.send` | yes | `ops_request` | – |
| POST | `/v1/ops/announcements/preview` | `announcements.send` | yes | `ops_read` | – |
| GET | `/v1/ops/audit` | `audit.view` | n/a (read) | – | – |
| POST | `/v1/ops/bachs/account-recovery` | `payments.repair` | yes | – | – |
| POST | `/v1/ops/bachs/checkout-recovery` | `payments.repair` | yes | – | – |
| POST | `/v1/ops/bachs/fee-bearer-confirmation` | `payments.repair` | yes | – | – |
| POST | `/v1/ops/business-notes/{tipId}/reveal` | `private.view` | yes | – | – |
| POST | `/v1/ops/business-notes/{tipId}/review` | `issues.resolve` | yes | – | – |
| GET | `/v1/ops/business-pro-price` | `pro.price` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/business-pro-price` | `pro.price` | yes | `ops_request` | – |
| GET | `/v1/ops/businesses` | `search.view` | n/a (read) | – | – |
| GET | `/v1/ops/businesses/{id}` | `search.view` | n/a (read) | – | – |
| POST | `/v1/ops/businesses/{id}/daily-limit` | `businesses.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/businesses/{id}/logo` | `search.view` | n/a (read) | – | – |
| GET | `/v1/ops/businesses/{id}/money` | `private.view` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/businesses/{id}/money/partner` | `private.view` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/businesses/{id}/name-changes/{changeId}/approve` | `businesses.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/businesses/{id}/name-changes/{changeId}/refuse` | `businesses.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/businesses/{id}/owners/{managerId}/remove` | `businesses.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/businesses/{id}/restore` | `businesses.manage` | yes | – | – |
| POST | `/v1/ops/businesses/{id}/reveal` | `private.view` | yes | – | – |
| POST | `/v1/ops/businesses/{id}/suspend` | `businesses.manage` | yes | – | – |
| POST | `/v1/ops/businesses/{id}/verify` | `businesses.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/businesses/bank-name-reviews/{reviewId}/approve` | `bank_names.review` | yes | `ops_request` | – |
| POST | `/v1/ops/businesses/bank-name-reviews/{reviewId}/refuse` | `bank_names.review` | yes | `ops_request` | – |
| GET | `/v1/ops/card-costs` | `fees.manage` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/card-costs` | `fees.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/changelog` | `changelog.edit,changelog.publish` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/changelog/{number}` | `changelog.edit,changelog.publish` | n/a (read) | `ops_read` | – |
| PUT | `/v1/ops/changelog/{number}` | `changelog.edit,changelog.publish` | yes | `ops_request` | – |
| POST | `/v1/ops/changelog/{number}/approve` | `changelog.publish` | yes | `ops_request` | – |
| POST | `/v1/ops/changelog/{number}/ask` | `changelog.edit` | yes | `ops_request` | – |
| POST | `/v1/ops/changelog/{number}/withdraw` | `changelog.edit,changelog.publish` | yes | `ops_request` | – |
| GET | `/v1/ops/collect-settings` | `fees.manage` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/collect-settings` | `fees.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/collect-transfers/pause` | `payments.repair` | yes | `ops_request` | – |
| POST | `/v1/ops/collect-transfers/resume` | `payments.repair` | yes | `ops_request` | – |
| GET | `/v1/ops/collect/bank-names` | `bank_names.review` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/collect/bank-names/{reviewId}/approve` | `bank_names.review` | yes | `ops_request` | – |
| POST | `/v1/ops/collect/bank-names/{reviewId}/refuse` | `bank_names.review` | yes | `ops_request` | – |
| GET | `/v1/ops/collect/disputes` | `collect.view` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/collect/disputes/{id}` | `collect.view` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/collect/disputes/{id}/evidence` | `collect.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/collect/disputes/{id}/evidence/files` | `collect.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/collect/disputes/{id}/evidence/files/{index}/remove` | `collect.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/collect/disputes/{id}/release-hold` | `collect.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/collect/held` | `collect.view` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/collect/name` | `recoveries.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/collect/refunds/{tipId}/record-paid` | `collect.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/collect/reserve` | `collect.view` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/collect/same-bank` | `collect.view` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/collect/same-bank/{profileId}/clear` | `collect.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/collect/transfers` | `collect.view` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/collect/transfers/{id}/record-paid` | `collect.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/collect/transfers/{id}/retry` | `collect.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/collect/transfers/{id}/review` | `collect.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/collect/unclaimed` | `collect.view` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/database-budget` | `issues.view` | n/a (read) | – | – |
| GET | `/v1/ops/developers/alerts` | `developers.view,developers.manage` | n/a (read) | – | – |
| POST | `/v1/ops/developers/alerts/{id}/handled` | `developers.manage` | yes | – | – |
| GET | `/v1/ops/developers/app-fees` | `developers.view,developers.manage` | n/a (read) | – | – |
| GET | `/v1/ops/developers/app-fees/{appId}` | `developers.view,developers.manage` | n/a (read) | – | – |
| POST | `/v1/ops/developers/app-fees/cap` | `fees.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/developers/app-fees/sandbox` | `fees.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/developers/apps` | `developers.view,developers.manage` | n/a (read) | – | – |
| POST | `/v1/ops/developers/apps/{appId}/rate` | `fees.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/developers/apps/{clientId}` | `developers.view,developers.manage` | n/a (read) | – | – |
| POST | `/v1/ops/developers/apps/{clientId}/approve` | `developers.manage` | yes | – | – |
| POST | `/v1/ops/developers/apps/{clientId}/reject` | `developers.manage` | yes | – | – |
| POST | `/v1/ops/developers/apps/{clientId}/restore` | `developers.manage` | yes | – | – |
| POST | `/v1/ops/developers/apps/{clientId}/suspend` | `developers.manage` | yes | – | – |
| GET | `/v1/ops/developers/apps/{clientId}/url-check` | `developers.view,developers.manage` | n/a (read) | `developer_apps` | – |
| GET | `/v1/ops/developers/keys` | `developers.view,developers.manage` | n/a (read) | – | – |
| POST | `/v1/ops/developers/keys/{keyId}/revoke` | `developers.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/developers/limits` | `developers.view,developers.manage` | n/a (read) | – | – |
| POST | `/v1/ops/developers/limits` | `developers.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/developers/overview` | `developers.view,developers.manage` | n/a (read) | – | – |
| GET | `/v1/ops/dollar-tips` | `fees.manage` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/dollar-tips` | `fees.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/email/export.csv` | `email.export` | n/a (read) | – | – |
| GET | `/v1/ops/email/messages` | `issues.view,email.read,email.export` | n/a (read) | – | – |
| GET | `/v1/ops/email/messages/{id}/content` | `email.read` | n/a (read) | – | – |
| POST | `/v1/ops/email/messages/{id}/reveal-recipient` | `private.view` | yes | – | – |
| GET | `/v1/ops/email/messages/{id}/timeline` | `email.read` | n/a (read) | – | – |
| GET | `/v1/ops/email/series` | `issues.view,email.read,email.export` | n/a (read) | – | – |
| GET | `/v1/ops/email/summary` | `issues.view,email.read,email.export` | n/a (read) | – | – |
| GET | `/v1/ops/fee-waivers` | `fees.manage` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/fee-waivers` | `fees.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/fee-waivers/businesses/{businessId}` | `fees.manage` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/fee-waivers/organisations/{organisationId}` | `fees.manage` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/fee-waivers/profiles/{profileId}` | `fees.manage` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/giving-pro-price` | `pro.price` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/giving-pro-price` | `pro.price` | yes | `ops_request` | – |
| POST | `/v1/ops/giving/bank-name-reviews/{reviewId}/approve` | `bank_names.review` | yes | `ops_request` | – |
| POST | `/v1/ops/giving/bank-name-reviews/{reviewId}/refuse` | `bank_names.review` | yes | `ops_request` | – |
| GET | `/v1/ops/giving/default-route` | `giving.manage` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/giving/default-route` | `giving.route` | yes | `ops_request` | – |
| GET | `/v1/ops/giving/fees` | `giving.fees` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/giving/fees` | `giving.fees` | yes | `ops_request` | – |
| GET | `/v1/ops/giving/gifts` | `search.view` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/giving/limits` | `giving.fees` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/giving/limits` | `giving.fees` | yes | `ops_request` | – |
| GET | `/v1/ops/giving/organisations` | `search.view` | n/a (read) | – | – |
| GET | `/v1/ops/giving/organisations/{id}` | `search.view` | n/a (read) | – | – |
| POST | `/v1/ops/giving/organisations/{id}/documents/{docId}/open` | `private.view` | yes | – | – |
| POST | `/v1/ops/giving/organisations/{id}/request-more` | `giving.manage` | yes | – | – |
| POST | `/v1/ops/giving/organisations/{id}/restore` | `giving.manage` | yes | – | – |
| POST | `/v1/ops/giving/organisations/{id}/reveal` | `private.view` | yes | – | – |
| GET | `/v1/ops/giving/organisations/{id}/route` | `giving.manage` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/giving/organisations/{id}/route/direct-account` | `giving.route` | yes | `ops_request` | – |
| POST | `/v1/ops/giving/organisations/{id}/route/direct-account/refresh` | `giving.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/giving/organisations/{id}/route/switch` | `giving.route` | yes | `ops_request` | – |
| POST | `/v1/ops/giving/organisations/{id}/suspend` | `giving.manage` | yes | – | – |
| POST | `/v1/ops/giving/organisations/{id}/verify` | `giving.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/giving/organisations/{organisationId}/fee` | `giving.fees` | yes | `ops_request` | – |
| GET | `/v1/ops/giving/organisations/{organisationId}/money` | `giving.manage` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/giving/overview` | `search.view` | n/a (read) | – | – |
| GET | `/v1/ops/giving/settings` | `fees.manage` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/giving/settings` | `fees.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/giving/verifications` | `search.view` | n/a (read) | – | – |
| GET | `/v1/ops/issues` | `issues.view` | n/a (read) | – | – |
| GET | `/v1/ops/issues/{id}` | `issues.view` | n/a (read) | – | – |
| POST | `/v1/ops/issues/{id}/notes` | `issues.view` | yes | – | – |
| POST | `/v1/ops/issues/{id}/payout-apply` | `payouts.resolve` | yes | `ops_request` | – |
| POST | `/v1/ops/issues/{id}/payout-mark-failed` | `payouts.resolve` | yes | `ops_request` | – |
| POST | `/v1/ops/issues/{id}/payout-read` | `payouts.resolve` | yes | – | – |
| POST | `/v1/ops/issues/{id}/payout-resume` | `payouts.resolve` | yes | – | – |
| POST | `/v1/ops/issues/{id}/resolve` | `issues.resolve` | yes | `ops_request (money closes only)` | – |
| POST | `/v1/ops/issues/{id}/reveal` | `private.view` | yes | – | – |
| POST | `/v1/ops/issues/{id}/reverse-tip` | `payments.repair` | yes | `ops_request` | – |
| GET | `/v1/ops/market` | `analytics.view` | n/a (read) | – | – |
| POST | `/v1/ops/market` | `market.edit` | yes | – | – |
| PATCH | `/v1/ops/market/{id}` | `market.edit` | yes | – | – |
| POST | `/v1/ops/market/{id}/archive` | `market.edit` | yes | – | – |
| GET | `/v1/ops/market/series` | `analytics.view` | n/a (read) | – | – |
| GET | `/v1/ops/metrics/health` | `analytics.view` | n/a (read) | – | – |
| GET | `/v1/ops/metrics/visibility` | `analytics.view` | n/a (read) | – | – |
| GET | `/v1/ops/older-accounts` | `collect.view` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/older-accounts/{profileId}/offer` | `collect.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/older-accounts/{profileId}/offer/{moveId}/withdraw` | `collect.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/pages/{handle}/handle-changes` | `pages.plan` | yes | – | – |
| POST | `/v1/ops/pages/{profileId}/fee` | `fees.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/pages/{profileId}/fee-free` | `fees.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/pages/{profileId}/images/{image}` | `pages.suspend` | n/a (read) | – | – |
| POST | `/v1/ops/pages/{profileId}/images/{image}/remove` | `pages.suspend` | yes | – | – |
| POST | `/v1/ops/pages/{profileId}/plan` | `pages.plan` | yes | – | – |
| GET | `/v1/ops/pages/{profileId}/pricing` | `fees.manage` | n/a (read) | – | – |
| GET | `/v1/ops/pages/{profileId}/pro` | `pages.plan` | n/a (read) | – | – |
| GET | `/v1/ops/pages/{profileId}/reset` | `accounts.reset` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/pages/{profileId}/reset` | `accounts.reset` | yes | `ops_request` | – |
| POST | `/v1/ops/pages/{profileId}/reset/cancel` | `accounts.reset` | yes | `ops_request` | – |
| GET | `/v1/ops/pages/{profileId}/studio-images/{imageId}` | `pages.suspend` | n/a (read) | – | – |
| POST | `/v1/ops/pages/{profileId}/studio-images/{imageId}/remove` | `pages.suspend` | yes | – | – |
| POST | `/v1/ops/pages/{profileId}/suspend` | `pages.suspend` | yes | – | – |
| POST | `/v1/ops/pages/{profileId}/unsuspend` | `pages.suspend` | yes | – | – |
| GET | `/v1/ops/pages/{profileId}/withdrawal-freeze` | `payouts.resolve` | n/a (read) | – | – |
| POST | `/v1/ops/pages/{profileId}/withdrawal-freeze` | `payouts.resolve` | yes | – | – |
| GET | `/v1/ops/plan-fees` | `fees.manage` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/plan-fees` | `fees.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/pro-price` | `pro.price` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/pro-price` | `pro.price` | yes | `ops_request` | – |
| GET | `/v1/ops/pro/businesses/{businessId}/payments` | `payments.repair` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/pro/pages/{profileId}/payments` | `payments.repair` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/pro/purchases/{purchaseId}/refund` | `payments.repair` | yes | `ops_request` | – |
| GET | `/v1/ops/providers/mail` | `issues.view,providers.manage` | n/a (read) | – | – |
| POST | `/v1/ops/providers/mail/{provider}/health/clear` | `providers.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/providers/mail/{provider}/test` | `providers.manage` | yes | – | – |
| POST | `/v1/ops/providers/mail/active` | `providers.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/providers/mail/failover` | `providers.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/providers/overrides` | `providers.manage` | yes | – | – |
| POST | `/v1/ops/providers/overrides/remove` | `providers.manage` | yes | – | – |
| GET | `/v1/ops/providers/payments/retire` | `providers.manage` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/providers/suppressions/lookup` | `private.view` | yes | – | – |
| POST | `/v1/ops/providers/suppressions/remove` | `providers.manage` | yes | – | – |
| POST | `/v1/ops/providers/tests/confirm` | `issues.view,providers.manage` | yes | – | – |
| POST | `/v1/ops/recheck` | `payments.recheck` | yes | – | – |
| POST | `/v1/ops/referrals/attributions/{id}/exclude` | `referrals.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/referrals/attributions/{id}/reassign` | `referrals.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/referrals/brms` | `referrals.view` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/referrals/brms` | `referrals.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/referrals/brms/{userId}/code` | `referrals.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/referrals/brms/{userId}/end` | `referrals.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/referrals/brms/{userId}/export.csv` | `referrals.view` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/referrals/codes/{codeId}/off` | `referrals.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/referrals/flags` | `referrals.view` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/referrals/flags/{flagId}/clear` | `referrals.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/referrals/referrers/{userId}` | `referrals.view` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/referrals/settings` | `referrals.view` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/referrals/settings` | `referrals.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/search` | `search.view` | n/a (read) | – | – |
| GET | `/v1/ops/split-accounts` | `issues.view` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/split-accounts/read` | `issues.view` | yes | `ops_read` | – |
| GET | `/v1/ops/staff` | `staff.manage` | n/a (read) | – | – |
| POST | `/v1/ops/staff` | `staff.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/staff-activity` | `audit.view` | n/a (read) | – | – |
| GET | `/v1/ops/staff/{userId}/access` | `staff.manage` | n/a (read) | – | – |
| PUT | `/v1/ops/staff/{userId}/access` | `staff.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/staff/{userId}/remove` | `staff.manage` | yes | – | – |
| POST | `/v1/ops/staff/{userId}/resend-invitation` | `staff.manage` | yes | – | – |
| POST | `/v1/ops/staff/{userId}/reset-authenticator` | `staff.manage` | yes | `ops_request` | – |
| PUT | `/v1/ops/staff/{userId}/role` | `staff.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/staff/roles` | `staff.manage` | n/a (read) | – | – |
| POST | `/v1/ops/staff/roles` | `staff.manage` | yes | – | – |
| PATCH | `/v1/ops/staff/roles/{roleId}` | `staff.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/staff/roles/{roleId}/delete` | `staff.manage` | yes | – | – |
| POST | `/v1/ops/staff/roles/{roleId}/impact` | `staff.manage` | yes | – | – |
| GET | `/v1/ops/switches` | `switches.manage` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/switches/{key}` | `switches.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/switches/dashboard-preview/emails` | `switches.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/switches/dashboard-preview/emails/{id}/remove` | `switches.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/switches/dashboard-trial/feedback` | `switches.manage` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/switches/dashboard-trial/people` | `switches.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/switches/dashboard-trial/people/{id}/move` | `switches.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/switches/dashboard-trial/people/{id}/remove` | `switches.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/switches/display/{key}` | `switches.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/tips/{tipId}/dollars` | `payments.repair` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/tips/{tipId}/refund` | `payments.repair` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/tips/{tipId}/refund` | `payments.repair` | yes | `ops_request` | – |
| POST | `/v1/ops/tips/{tipId}/refund/absorb-gap` | `payments.repair` | yes | `ops_request` | – |
| POST | `/v1/ops/tips/{tipId}/refund/return` | `payments.repair` | yes | `ops_request` | – |
| GET | `/v1/ops/transactions` | `search.view` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/transactions/{kind}/{id}` | `search.view` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/usernames` | `usernames.manage` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/usernames` | `usernames.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/usernames/{name}/assign` | `usernames.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/usernames/{name}/handover-link` | `usernames.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/usernames/{name}/handover-link/cancel` | `usernames.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/usernames/{name}/release` | `usernames.manage` | yes | `ops_request` | – |
| POST | `/v1/ops/usernames/{name}/take-back` | `usernames.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/usernames/check/{name}` | `usernames.manage` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/usernames/handover-accounts` | `usernames.manage` | yes | `ops_read` | – |
| POST | `/v1/ops/usernames/take-backs/{id}/cancel` | `usernames.manage` | yes | `ops_request` | – |
| GET | `/v1/ops/users` | `search.view` | n/a (read) | – | – |
| GET | `/v1/ops/users/{id}/money` | `private.view` | n/a (read) | `ops_read` | – |
| GET | `/v1/ops/users/{id}/money/partner` | `private.view` | n/a (read) | `ops_read` | – |
| POST | `/v1/ops/users/{id}/reveal` | `private.view` | yes | – | – |
| GET | `/v1/ops/users/{id}/withdrawal-freeze` | `payouts.resolve` | n/a (read) | – | – |
| POST | `/v1/ops/users/{id}/withdrawal-freeze` | `payouts.resolve` | yes | – | – |
| POST | `/v1/ops/users/{userId}/cancel-recovery` | `recoveries.cancel` | yes | – | – |
| GET | `/v1/ops/withdrawals-switch` | `payouts.resolve` | n/a (read) | – | – |
| POST | `/v1/ops/withdrawals-switch` | `payouts.resolve` | yes | – | – |

#### Staff with a live admin grant (the operation checks each request)

| Method | Path | Needs CSRF check | Rate limit | Pretend only |
| --- | --- | --- | --- | --- |
| GET | `/v1/ops/approvals` | n/a (read) | – | – |
| POST | `/v1/ops/approvals/{id}/approve` | yes | `ops_code` | – |
| POST | `/v1/ops/approvals/{id}/approve-own` | yes | – | – |
| POST | `/v1/ops/approvals/{id}/cancel` | yes | – | – |
| POST | `/v1/ops/approvals/{id}/reject` | yes | – | – |
| GET | `/v1/ops/events` | n/a (read) | `live_connect` | – |
| GET | `/v1/ops/pages/{handle}` | n/a (read) | – | – |

<!-- /generated:routes -->
<!-- prettier-ignore-end -->

"Pretend only" routes exist only while payments or messages are pretend (the mock checkout, the development inbox, diagnostics and the mock webhook). They are refused in production. On staging they are live behind the preview password, and the development inbox there also needs the release token (threat model, P8).

## Public routes, and why each is public

Reviewed one by one; the test lists them and fails when one is added.

| Route                                                                                  | Why it is public                                                                                                                                                             | What limits it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`, `/health/live`, `/health/ready`                                         | Load balancers and uptime checks                                                                                                                                             | Reveal only "up/down"                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `GET /health/release`                                                                  | The release check and the watcher read the deployed version and mode                                                                                                         | No secrets; says nothing about people                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `GET /health/backups`                                                                  | The 15-minute watcher reads backup ages                                                                                                                                      | Ages and counts only, no file names; cached 30 s                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `GET /health/payments`                                                                 | The production watcher reads whether reserve checks have stopped                                                                                                             | Low, unreadable or stale, when read, and whether the job queue is nearly full: no amount, size or name                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `GET /v1/profiles/{handle}`                                                            | The public tipping page                                                                                                                                                      | Only live, active pages; nothing else answers differently from "not found"                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `POST /v1/profiles/{handle}/report`                                                    | Anyone can report a page                                                                                                                                                     | A reason from a fixed list; always answers the same; rate-limited                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `GET /v1/handles/{handle}/availability`                                                | Choosing a handle before signing up                                                                                                                                          | Rate-limited                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `GET /v1/avatars/{profileId}/{file}`                                                   | Profile photos on public pages                                                                                                                                               | Only the current photo of a live, active page                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `GET /v1/covers/{profileId}/{file}`                                                    | Uploaded covers on public pages                                                                                                                                              | Only the current cover of a live, active page, its 640/1080/1600 renditions and its 480/720 tall crops, same rule                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `GET /v1/studio-images/{profileId}/{imageId}/{version}/{file}`                         | Page Studio photos on public pages                                                                                                                                           | Only a crop (never the master) that the published design of a live, active Pro page uses, at its current version; 404 while Page Studio is off                                                                                                                                                                                                                                                                                                                                                                                                       |
| `GET /v1/b/{business}/{location}`, `GET /v1/b/{business}/{location}/{handle}`          | A printed business code opens these pages for a supporter without an account (PR B4)                                                                                         | Only verified, not paused businesses and open locations; only people whose page is live and can take a tip; a chosen first name and photo, never a full name, bio, contact or link; 404 while `BUSINESS_ENABLED` is off                                                                                                                                                                                                                                                                                                                              |
| `GET /v1/b/{business}`                                                                 | The business page: the places a supporter can pick from                                                                                                                      | Only verified, not paused businesses; open locations' name and address, never a person; 404 while `BUSINESS_ENABLED` is off                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `GET /v1/business-covers/{businessId}/{file}`                                          | A business's own cover on its public pages (Business Pro, ADR-0029)                                                                                                          | Only the current cover of a verified, not paused business on Business Pro; 404 while `BUSINESS_ENABLED`, `business_pro` or `business_pro_extras` is off                                                                                                                                                                                                                                                                                                                                                                                              |
| `GET /v1/business-logos/{businessId}/{file}`                                           | A business's logo in the header of its public pages                                                                                                                          | Only the current logo of a verified, not paused business; 404 while `BUSINESS_ENABLED` is off                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `GET /v1/place-photos/{locationId}/{file}`                                             | A place's own photo on a business's public pages (Business Pro, ADR-0029)                                                                                                    | The same, for an open place                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `GET /v1/b/{business}/people`                                                          | "I don't see them": find someone at another location of the business                                                                                                         | The same limits; at least 2 letters, at most 20 people; rate-limited (`business_public`), since a roster is what it could leak                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `GET /v1/qr-art/previews/{file}`                                                       | The marked preview of a Pro QR design, the same for every Free page                                                                                                          | Encodes only the TipMe home page and carries the Preview mark; fixed list of designs; drawn once and kept                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `POST /v1/tip-quotes`, `POST /v1/tip-intents`                                          | A supporter tips without an account                                                                                                                                          | Rate-limited; amounts and fees computed on the server; idempotency key                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `POST /v1/gifts`                                                                       | A giver gives to a Giving organisation without an account (TipMe Giving, Task 18; behind the `giving` switch)                                                                | Limited per device key, organisation and address (`gift_start`, not per address alone: a church shares one Wi-Fi); organisation, category and amount checked on the server; idempotency key; pretend money only                                                                                                                                                                                                                                                                                                                                      |
| `GET`, `POST /v1/mail/unsubscribe`                                                     | One-click unsubscribe from a mail app, with no session                                                                                                                       | A signed token naming one person and one optional email type; GET only shows a page; rate-limited                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `GET /v1/oauth/authorize/check`                                                        | The consent page (Connect with TipMe) asks which screen to show; a signed-in person is read from the session cookie when there is one                                        | Changes nothing and issues no code; answers 404 while `oauth_apps` is off; rate-limited per address                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `POST /v1/events`, `POST /v1/vitals`                                                   | Anonymous analytics and page speed                                                                                                                                           | A fixed list of names; honours Global Privacy Control and Do Not Track; rate-limited; off in production until D-07                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `GET /v1/dashboard-preview`                                                            | The web server asks, on each dashboard page load, whether a person on the new dashboard's preview list chose it (owner, 13 Dec 2026); it can't read the API's session cookie | Answers only `on` true or false. Needs a sealed ticket (AES-256-GCM, key derived from `AUTH_CODE_SECRET`) naming one person, the list entry it was issued for and when; false, before any database read, for a missing, altered or expired (30 days) one, and false once that entry is removed. On staging the web server also sends the preview key. Rate-limited per address (`dashboard_preview`). Staff with `switches.manage` can confirm a guessed full address is listed (adding it twice is refused): accepted, they already manage the list |
| `GET /v1/dashboard-trial`                                                              | The web server asks, on each dashboard page load, whether a person in the redesigned dashboard's trial sees it (25 Dec 2026)                                                 | As `GET /v1/dashboard-preview`, with its own key: only `on` true or false, a sealed ticket naming one person and one list entry, false once that entry is removed or moved, or the person went back to the old dashboard. Rate-limited per address (`dashboard_trial`)                                                                                                                                                                                                                                                                               |
| `POST /v1/auth/code`, `/v1/auth/verify`, `/v1/auth/recover*`, `/v1/auth/email/confirm` | Signing in and recovering an account happen before there is a session                                                                                                        | Per-address and per-number limits; lockouts; codes expire                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

10. **A business owner never ends another owner's seat** (interim lock, 14 Nov 2026). `POST /v1/me/businesses/{id}/managers/{managerId}/remove` on another owner answers `403 OWNER_REMOVAL_NEEDS_TIPME`, changes nothing and writes a `business.owner_removal_blocked` audit row. An owner may still step down (never the last one: `409 BUSINESS_LAST_OWNER`) and still removes location managers. Only TipMe staff remove an owner, through the serious action `business.owner_remove` (`businesses.manage`, a written reason, a fresh code and a second person; nobody who runs the business can ask or decide it). It never removes the last owner, the founding owner included. Every owner is emailed (security mail) about a refused attempt, an owner stepping down and a removal by TipMe, the person it concerns included. The full removal procedure, with notice to both owners and a chance to object, is plan #204 Phase E.
11. **Every owner of a business hears of a new one** (25 Dec 2026). An email goes to all of them when an owner is invited and again when one joins, whoever did it: an owner can change the bank and withdraw. Inviting staff or a location manager sends none.
12. **A session alone never makes an owner** (25 Dec 2026). `POST /v1/me/businesses/{id}/invitations` with `role: owner` needs `emailCode`, whoever is named and however (username, email or link); without it: `409 OWNER_INVITE_CODE_NEEDED`. `POST …/invitations/owner-code` emails the code to the inviting owner's own verified address. The code has its own purpose (`business_owner_invite`) and is bound to one business and one person (or to a link), so no other code invites an owner and it does nothing else. It is checked and spent in the transaction that makes the invitation, with the limits every emailed code has (10 minutes, three an hour, 15 minutes' lock after five wrong tries); none is sent or taken for 72 hours after that owner's sign-in email changed (`409 OWNER_INVITE_HELD`). Someone who already has an open owner invitation is refused before a code is made (`409 OWNER_INVITE_OPEN`, with when it ends), the same whether or not they blocked the business; no code is sent and none is counted. Once a code is out, only the code that made the open invitation gets its answer again: a wrong one is a wrong try, and another right one is refused as open. The code's email and the notice to every owner name the business and who is invited (the username, the partly hidden address, or that it is a link). The database refuses an open owner invitation with no code. When an owner's seat ends (stepping down, removal by TipMe, or deleting their account), the open owner invitations they sent for that business are cancelled in the same transaction, so nobody comes back by their own link; other invitations stay. The other way to be an owner is to create the business. Staff and location managers need no code.

## Where it is tested

| Rule                                                          | Test                                                                                                                                                                    |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A recipient cannot read or change another recipient's data    | `tests/integration/profiles-api.test.mjs`, `tests/integration/dashboard-api.test.mjs`, `tests/integration/message-reports.test.mjs`                                     |
| The admin area is invisible to everyone else                  | `tests/integration/ops-access.test.mjs`                                                                                                                                 |
| A role without a permission gets 403                          | `tests/integration/ops-access.test.mjs`, `tests/integration/pro-tipping.test.mjs`                                                                                       |
| State-changing routes need the CSRF check                     | `tests/integration/ops-access.test.mjs`, `scripts/generate-docs.test.mjs` (every route)                                                                                 |
| The public routes are the reviewed ones                       | `scripts/generate-docs.test.mjs`                                                                                                                                        |
| Rate limits                                                   | `tests/integration/auth-api.test.mjs`, `tests/integration/profile-reports.test.mjs`, `tests/integration/avatars-limit.test.mjs`                                         |
| Webhooks: forged, replayed, duplicate and out-of-order events | `tests/integration/webhooks.test.mjs`, `packages/payments/test/`                                                                                                        |
| The private-preview gate                                      | `tests/integration/preview-gate.test.mjs`, `apps/web/test/preview-gate.test.mjs`                                                                                        |
| Searches and reveals are audited                              | `tests/integration/ops-search.test.mjs`, `tests/integration/ops-issues.test.mjs`                                                                                        |
| Staff authentication and lockout                              | `tests/integration/ops-access.test.mjs`, `packages/database/test/integration/staff.test.mjs`                                                                            |
| Every owner hears when an owner is invited or joins           | `packages/database/test/integration/business-invitations.test.mjs`                                                                                                      |
| Inviting an owner needs the inviting owner's emailed code     | `packages/database/test/integration/business-owner-code.test.mjs`, `tests/integration/business-invitations-api.test.mjs`                                                |
| An owner can't remove another business owner                  | `tests/integration/business-manage-api.test.mjs`, `tests/integration/ops-business-owner-remove.test.mjs`, `packages/database/test/integration/business-manage.test.mjs` |

## Not done yet (needs a decision)

- Removing a business owner: until plan #204 Phase E, only through TipMe support and `business.owner_remove`, with no notice period or objection step yet.
- A separate read-only support role: a database row away, but its permissions are not decided.
