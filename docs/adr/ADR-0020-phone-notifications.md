# ADR-0020 — Notifications on the phone

Date: 2026-12-28
Status: PROPOSED. The owner asked for four on 28 December 2026: a tip arrives, a withdrawal lands, a withdrawal fails, something is wrong with the account. Built and off (`phone_alerts`). Never delivered to a real phone: that needs Apple's developer account and a Firebase project.
Owners: Product (owner), Engineering

This is a product decision, not a legal or store approval. D-02, D-04, D-06, D-07 and D-11 stay OPEN.

## Context

The app has everything a person does on the dashboard, but it only speaks while it is open. ADR-0018 left notifications out because they need work on the server, and keys from Apple and Google.

## Options considered

- **Expo's push service, or OneSignal and the like.** Less to build. Every tip's news would pass through one more company, which would also hold each phone's address.
- **Straight to Apple and Google.** Chosen. Both must be told anyway: nobody else can wake a phone.

## Decision

1. **Four events and no others.** Reports, guides and news stay in the bell and in email.
2. **The phone is asked after the first tip,** and only when someone presses "Turn on". "Not now" is remembered on that phone. Settings always has the choice.
3. **The choices belong to the phone, not the account:** tips, withdrawals, problems with the account, and whether names and amounts may show. The website's email choices are unchanged.
4. **A lock screen gives nothing away** until the person turns on "Show names and amounts". Until then it says "You got a tip" and no more.
5. **A phone belongs to the sign-in it was turned on with.** Signing out, here or from another device, ends its notifications. Signing in again asks again.
6. **Word is left in the same transaction as the event,** one row for each phone, so a tip that is recorded is told and one that isn't never is. The worker sends the rows, tries again for about two and a half hours, and drops anything a day old.
7. **A tap opens only one of the app's own screens.** An address of any other kind is ignored.
8. **With the app open, a tip shows no banner:** it has its own moment on screen.
9. **Withdrawals of a business, a Giving organisation or an app** are told to the person who is told of them today.

## Financial, security, privacy and accessibility impacts

- **Money.** None. A notification reads what was already decided and changes nothing. A failure to send never touches a tip or a withdrawal.
- **Security.** Four settings, on the worker only. A phone's address is a secret: it is never logged and never shown, not even to its owner. An address that turns up with another account leaves the first one.
- **Privacy.** Apple or Google learns that TipMe sent this phone a notification, and reads its words. With "Show names and amounts" off, those words hold no name or amount. The words are wiped once sent, and the row goes after 7 days. Entries: `docs/security/privacy-register.md`. The Privacy page must say this before the switch goes on.
- **Accessibility.** The phone draws and reads out its own notifications. Every switch in Settings has its words.

## Rollout and rollback

`docs/runbooks/phone-alerts.md`. Off, the app offers nothing and nothing is written or sent. Migration `0196` adds two tables and changes no existing data.

## Consequences

- Someone with two phones is told on both.
- Apple and Google promise no delivery. Email and the bell remain the record.
- The app needs one more native package, `expo-notifications`. Expo's own push service is not used.

## Validation evidence

- `packages/domain/test/phone-alerts.test.mjs`, `packages/database/test/integration/phone-alerts.test.mjs`, `tests/integration/phone-alerts-api.test.mjs`, `apps/worker/test/push.test.mjs` (against a pretend Apple and Google), `apps/worker/test/phone-alerts-loop.test.mjs`, `apps/mobile/test/phone-alerts.test.tsx` and `phone-alerts-android.test.ts`.
- **Not done:** a notification on a real phone, from either company.

## Linked PRD requirements

Notifications; the phone app (ADR-0018).
