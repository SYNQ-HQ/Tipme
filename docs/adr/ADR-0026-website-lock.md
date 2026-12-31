# ADR-0026 — Locking TipMe in a browser

Date: 2026-12-31
Status: PROPOSED. The owner approved the drawings (review board, batch 48) and asked for it to be built as a pull request on 31 December 2026, not to be merged yet. Behind the `browser_lock` switch, which is off.
Owners: Product (owner), Engineering

This is a product decision, not a legal approval. D-02, D-04, D-06, D-07 and D-11 stay OPEN.

## Context

A session lasts 30 days. Someone who sits down at a browser that was left signed in can read a person's balance, tips and notes, and change their page. Moving money already needs the withdrawal PIN (ADR-0017). The phone apps have a lock of their own (ADR-0025).

## Options considered

- **A cover the page draws by itself.** Nothing to build on the server, but reloading, another tab or the browser's own tools would go around it.
- **A shorter session for everyone.** Signing in again needs an emailed code each time, for people who never asked for it.
- **A new PIN for the website.** One more thing to remember, and a third PIN.
- **A lock the server holds, opened by the withdrawal PIN or an emailed code.** Chosen.

## Decision

1. **It is the person's choice, for one browser, and off until then.** It is in Settings, Sign-in and security.
2. **It locks 15 minutes after the browser was last used.** A press, a key, a move of the pointer or a scroll counts as use, and is told to the server at most once a minute. A tab that only updates itself does not count.
3. **The server holds it.** `sessions.open_until` is the moment from which the browser is locked; null means no lock. A locked browser is answered `423 BROWSER_LOCKED` by every signed-in route. It may only read the state of its lock, ask for a code, open itself and sign out. Admin, live updates, Connect with TipMe and invitations treat it as signed out.
4. **The page goes away by itself too.** At 15 minutes it is taken off the screen, not covered, without waiting for the server. After unlocking it is read again from the start, so words typed and not saved are lost.
5. **The withdrawal PIN opens it, or a code sent to the account's own confirmed email.** Someone with no PIN, or a locked one, uses the code. An account with no confirmed email can't turn the lock on.
6. **Wrong PINs count with a withdrawal's.** Five in a row, in either place, lock the PIN: otherwise the locked page would give five more guesses at what moves money. The 24-hour wait after a new PIN does not stop it from unlocking.
7. **A browser that isn't locked never judges a PIN** sent to the unlock route.
8. **Signing in again opens it, and the lock stays on** in that browser. The locked session is ended.
9. **All tabs are one browser.** Using one keeps the others open, and unlocking one opens the others.
10. **Turning it off needs an open browser, and no PIN.**
11. **With the switch off nothing is locked.** Whether it is on is read from the database, and only for a browser that was left too long; if it can't be read, the request fails and nothing is shown.

## Financial, security, privacy and accessibility impacts

- **Money.** None. Withdrawals ask for the PIN as before, in a browser that was just unlocked too.
- **Security.** It keeps out someone who uses a browser that was left open. It does not protect against someone who has taken over the computer, or who can read the person's email.
- **Privacy.** The locked page shows the username, or a login with no page's email with most of it hidden. The browser keeps one time and nothing else: no name, PIN or token.
- **Accessibility.** The locked page is a form with a heading, a label and its errors read out. No time limit applies to typing: each key counts as use.

## Rollout and rollback

One migration, 0201, which only adds: a nullable column on `sessions` and one more purpose for email codes. The column is null everywhere until someone turns the lock on, and older copies ignore it.

Turn `browser_lock` on only after every API copy runs a release with the lock: an older copy would answer a locked browser. It needs `dashboard_redesign`, where its setting is. Turning it off opens every browser at once; those with the lock on have it again when it is turned back on.

## Consequences

- A new route is locked by default. One that a locked browser may use needs `@AllowWhenLocked()`, and the test that reads every route from `docs/api/openapi.json` names it.
- Anything that finds the session without the guard must use `resolveSession`, which answers a locked browser as signed out.

## Validation evidence

- `packages/database/test/integration/browser-lock.test.mjs` and `tests/integration/browser-lock-api.test.mjs`, which asks every route as a locked browser.
- `apps/web/test/browser-lock.test.mjs` and `tests/e2e/browser-lock.spec.ts`.
