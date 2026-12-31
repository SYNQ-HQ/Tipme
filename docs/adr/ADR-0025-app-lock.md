# ADR-0025 — Locking TipMe on a phone

Date: 2026-12-31
Status: PROPOSED. The owner approved the drawings (review board, batch 48) and asked for it to be built in the phone apps on 31 December 2026. The website's lock is drawn and not approved.
Owners: Product (owner), Engineering

This is a product decision, not a legal or store approval. D-02, D-04, D-06, D-07 and D-11 stay OPEN.

## Context

Someone who holds an unlocked phone can open TipMe and read a person's balance, tips and notes. Moving money already needs the withdrawal PIN (ADR-0017). The owner asked for a way to lock the app itself, with a PIN or a face, whichever the person likes at that moment.

## Options considered

- **The phone's own passcode.** Nothing to remember, but the owner wanted a PIN of the app's own.
- **The withdrawal PIN again.** Fewer things to remember. It would be typed many times a day, in front of people, and it is what moves money.
- **A PIN held by the server.** The same on every phone, and no use without a connection.
- **A PIN of six digits kept on this phone only.** Chosen.

## Decision

1. **It is the person's choice, and off until then.** It is offered once on a phone, on Home, once tips have come before. After that it is in Sign-in and security.
2. **Six digits, not four,** so it isn't mistaken for the withdrawal PIN. The easiest ones are refused: runs, one part again and again, three pairs.
3. **The PIN is never written down.** The phone keeps a mark of it, made with a key that stays in its keychain (iPhone) or its keystore (Android). Whoever copied what the app stores couldn't try PINs against it elsewhere.
4. **A face or a finger can stand in for it,** and the PIN always works too. Behind the face is only a word: that it could be read says it was them. As in ADR-0022, a face added later doesn't count until the PIN has been typed once.
5. **An iPhone looks once by itself. Android asks for nothing by itself,** as in ADR-0022.
6. **It locks when TipMe is closed, and after a minute away.** A clock that was turned back counts as longer.
7. **As TipMe opens, nothing is read or drawn before it is opened.** After a minute away the page they were on stays under the cover, with what was typed on it.
8. **Five wrong PINs, and only signing in again helps.** A try is written down before it is looked at, so closing the app wins none back. A forgotten PIN has the same way out. Signing out has to be heard by the server first.
9. **Signing out takes the lock with it.** It is this person's. Whoever signs in next is offered a new one.
10. **Changing the PIN or turning the lock off needs the PIN.**
11. **The QR code can be shown without opening TipMe.** It is public, and a phone on a counter needs it.
12. **The list of open apps shows no picture of what was open** while there is a lock. An iPhone shows the launch screen there. Android from 13 on shows nothing; before 13 Android has no such setting.

## Financial, security, privacy and accessibility impacts

- **Money.** None. The withdrawal PIN is asked for as before, also in a TipMe that was just opened.
- **Security.** It keeps out someone who picks up the phone. It is not a defence against someone who has broken into the phone itself, and it changes nothing on the server: another phone or a browser signs in as before.
- **Privacy.** Neither the PIN, its mark nor anything about a face leaves the phone. Widgets and notifications follow their own settings ("Hide amounts", details in notifications), as before.
- **Accessibility.** The PIN is always there to type. What is under the cover isn't read out.

## Rollout and rollback

No server change, no switch, no migration: it comes with a version of the app. An app built without its native part offers no lock. To take it back, ship an app without it.

## Consequences

- A second native module in `modules/face-pin`, and no new package.
- Someone who forgets the PIN needs their email, once.

## Validation evidence

- `apps/mobile/test/app-lock.test.tsx`, on both phones, and `apps/mobile/test/face-pin.test.mjs`.
