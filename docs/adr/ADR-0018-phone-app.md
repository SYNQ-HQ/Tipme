# ADR-0018 — A phone app for people who use TipMe

Date: 2026-12-28
Status: PROPOSED. The owner asked for the app on 28 December 2026 (full, React Native, in the new dashboard's style, Liquid Glass where the phone has it). Nothing here is released: no store listing, no signed build, no server change.
Owners: Product (owner), Engineering

Native apps were DEFERRED in `AGENTS.md`, `docs/00-DECISIONS.md` and the PRD ("propose separately with evidence"). The owner's request lifts that for building, not for releasing. It is not a legal, regulatory, payment-partner or app-store approval, and no D-item changes: D-02, D-04, D-06 and D-07 stay OPEN.

## Context

People run their TipMe from a phone, in a browser. The dashboard was redesigned in December 2026, and its rules (what to show, which words, what a role may do, each step of a withdrawal) live in plain TypeScript files and hooks, apart from the drawing.

## Decision

**What the app has.** Everything a person does for themselves: getting in, the dashboard, Giving, Business, staff work and the developer pages. The admin side, the landing page, and the pages supporters and givers see stay on the web.

1. **One brain, two faces.** The screens are drawn by the phone. The rules, words, reads and steps are the website's own files, imported (`@/x`), so a fee, a word or a guard is changed once. A file that needs a browser has a phone version in `apps/mobile/src/swaps`, and a test checks it offers every name the original does.
2. **Its own install.** `apps/mobile` is outside the root pnpm workspace, with its own lockfile. Inside it, React Native became a peer of the server's database package and would have reached the server images.
3. **The same addresses.** The website's paths are the app's routes. A link to a page the app has opens there.
4. **The phone's own parts.** Tab bar, page header, back gesture, share sheet, photo picker, printing and browser sheet are the system's. On iOS 26 and later they are Liquid Glass, as are the app's round buttons and tiles; before that, blur; on Android, Material's solid bar, edge to edge, with predictive back. Only controls are glass. Cards with words or money are solid, and "reduce transparency" turns all of it off.
5. **The session is the website's cookie.** It is HttpOnly, kept by the phone's own cookie store, and never read by the app's code. No token is stored.
6. **`Origin` on a change.** The API takes a change only when the request names the website and carries `x-tipme-csrf`. A phone app has no origin, so it names the website it belongs to. That guard stops _other websites_ using someone's browser. An app was never what it guards against, and any program could always send both headers. Nothing on the server is loosened.
7. **The server still decides money.** Fees, limits, balances and results are read, never worked out. A withdrawal uses the website's hook: one key per attempt, the PIN each time, and "we're checking" when an answer is lost.
8. **No demo.** The app first had one ("Look around first": made-up people, no server). The owner had it removed on 29 December 2026. The made-up people are in the tests only, and an app can't be built without the address of a TipMe.
9. **No analytics** (D-07), no crash reporting service, no advertising or tracking package.

## Not decided, or needed before anyone outside the team gets it

- **Buying Pro.** Apple and Google may require their own in-app purchase for a digital plan sold in an app, and take a share. Decided by the owner on 28 December 2026: each phone's store sells it (ADR-0019). Built and off.
- **Push notifications.** Four, decided by the owner on 28 December 2026 (ADR-0020). Built and off; they need Apple and Google credentials.
- **Store accounts, signing, privacy labels, age rating and review**, in SYNQ REPUBLIC LIMITED's name. Apple asks that an account can be closed in the app; it can.
- **An account for the stores' reviewers.** Reviewers must be able to get in, and signing in needs an emailed code. Before the app is sent for review they need a test account they can open. That touches sign-in, so it needs the owner's own approval. Not designed yet.
- **Links that open the app** (`www.usetipme.xyz/...`). Asked for by the owner on 28 December 2026 (ADR-0021). Built and off; they need the signing identities.
- **Old versions.** An app stays on phones for months. Before release the API needs a way to say "update TipMe", and shared answers may only grow.
- **Staging's preview password** is a page of the website.

## Options considered

- **The website in a shell.** Fast, but not what was asked: no system glass, sheets or gestures, and stores refuse thin wrappers.
- **Two native apps (Swift, Kotlin).** The best fit for each phone, but every rule would be written three times.
- **A shared package of rules first.** Cleaner to import from, but it would have moved hundreds of files that production is about to release. Worth doing later. The swaps folder shows which files need it.

## Consequences

- A change to a shared website file can break the app. Its type check and tests catch that only when they are run: there is no CI job for the app yet.
- React and React Native are pinned together. The website's React version may differ, and the app always uses its own copy.
- New native packages: see `docs/third-party-component-register.md`.
