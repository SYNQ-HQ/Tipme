# ADR-0021 — Links that open the phone app

Date: 2026-12-28
Status: PROPOSED. Asked for by the owner on 28 December 2026. Built and off: it needs the Apple team's id and the Android app's signing keys, which don't exist yet.
Owners: Product (owner), Engineering

## Context

Our emails link to the dashboard. On a phone with the TipMe app those links opened the website, where the person may not be signed in. The app already knows what to do with a link (ADR-0018, the same addresses). The phones have to be told that the links are the app's, and both ask the website first.

## Decision

1. **The website says which app.** `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`, from two settings. Unset, both are 404 and every link opens the website, as today. Neither holds a secret.
2. **Only `www.usetipme.xyz`.** The address without `www` answers with a redirect, and neither phone follows one when it asks. Our emails use `www`.
3. **What opens the app:** the dashboard and a username claim link. Without the app, the same link opens the website.
4. **What never does:** tip pages, receipts, giving pages, payment pages and the admin area, which the app doesn't have; and signing in, recovery, reset and email-check links, whose codes belong to the browser that asked.
5. **Money comes back to where it started.** A payment for a plan or a bank set-up started in the phone's browser returns to that browser, never to the app, which may hold another login or none. On iPhone the file leaves out exactly those returns (`#plan`, `#money`, `payment-account`, `direct-account`). Android can't see those parts of an address, so there Settings and the first pages of Giving and Business always open in the browser.
6. **A page the app doesn't know** offers the website, with Home under it. Apps stay on phones for months.

## Options considered

- **`tipme://` links.** Any app can claim them, and they do nothing on a phone without the app.
- **A page that asks "open in the app?".** One more tap each time, and it isn't needed.
- **Tip pages in the app.** Supporters pay on the website, and the app has no such screen.

## Consequences

- An email about a plan opens the website even on a phone with the app.
- Links in Giving and Settings emails open the app on iPhone and the website on Android.
- A new page on the dashboard opens the app on iPhone at once. On Android it must be added to `apps/mobile/app.config.ts` and released.
