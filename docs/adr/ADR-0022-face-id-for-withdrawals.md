# ADR-0022 — Face ID in the withdrawal PIN's place

Date: 2026-12-30
Status: PROPOSED. The owner asked for it to be built on 30 December 2026. Tried in a simulator, never on a real iPhone.
Owners: Product (owner), Engineering

This is a product decision, not a legal or store approval. D-02, D-04, D-06, D-07 and D-11 stay OPEN.

## Context

ADR-0017 asks for a four-digit PIN at every withdrawal. On an iPhone people expect their face or finger to do that. The rule must not become weaker: whoever only has the unlocked phone, or only the sign-in, must still not be able to move money.

## Options considered

- **The phone says "it was them", and the server believes it.** Less to type, and worthless: anyone who can call the API can say the same.
- **A key made on the phone, which signs each withdrawal** (a passkey). The strongest. It needs new server work, a way to take a lost phone's key back, and a security review of its own. It can come later, and nothing here stands in its way.
- **The phone keeps the PIN behind the person's face, and sends it as if typed.** Chosen. The server, its count of wrong tries and its waits are exactly what they were.

## Decision

1. **The server is unchanged.** Every withdrawal carries the PIN and the server checks it. Five wrong ones still lock withdrawals.
2. **The PIN is kept in the phone's keychain,** readable only after the phone has recognised its person at that moment. It never leaves that phone and is in no backup. The app asks for the face itself and then reads with that answer: on 30 December 2026 a simulator's keychain handed the PIN over without asking, and a phone that ever did the same would show nothing.
3. **It is lost when a face or finger is added or changed,** and when the phone's passcode is taken off. Someone who knows the passcode can add their own face; they then still need the PIN.
4. **Only a PIN the server has accepted is kept:** one just saved, or one that has just sent money. No route says whether a PIN is right, and none was added.
5. **It is offered once, after a PIN is set,** with "Use PIN only" beside it. The switch is in Sign-in and security. Turned on there, it starts after the next withdrawal made with the PIN.
6. **It looks once by itself** when the last step opens, after what will arrive and where are on the screen. After that only a press asks again.
7. **A kept PIN that turns out wrong is thrown away at once** and never tried twice.
8. **Signing out forgets it,** on this phone, from another device, or when the app finds it is signed out. It is never used for another login on the same phone.
9. **Giving withdrawals keep the emailed code,** as decided before. The website keeps the typed PIN. Android was added on 31 December 2026, below.

## Android (added 31 December 2026, asked for by the owner)

The same nine rules, but for the sixth, with Android's own parts:

- **Nothing asks by itself** (in the place of rule 6; the owner, 31 December 2026, after trying it on a Samsung). The last page shows what will arrive and where, then "Use your fingerprint" and "Use PIN". The PIN's boxes show only to someone who chose the PIN, or has to type it. Android's box has "Use PIN" too; not every phone was seen to show it, so the choice doesn't depend on it.
- **What counts.** A fingerprint, or a face where Android rates that phone's face unlock as strong enough to open a key (`BIOMETRIC_STRONG`). Many phones' face unlock isn't; there it is a fingerprint, or the PIN. TipMe asks the phone which of them it accepts, and names only that one.
- **Where the PIN is.** Locked with a key made in the phone's own keystore. The key can't leave the phone, opens once for each finger, and only after Android's own box has recognised the person. The PIN is stored only in its locked form, in the app's files, which are in no backup.
- **A finger or face added, or the screen lock taken off,** makes Android destroy the key. The PIN must then be typed.
- **Deleting the app** deletes both.

## Financial, security, privacy and accessibility impacts

- **Money.** The same request, key and checks. One look sends one request.
- **Security.** The PIN is now also on the phone, where before it was only in a head. It is behind the phone's own secure hardware, and useless without the sign-in, which is stored apart from it. It is never logged.
- **Privacy.** TipMe never receives anything about a face or a finger: the phone only answers yes or no. The Privacy page needs no new kind of data, but a line that says this would help; it is for the lawyer's round.
- **Accessibility.** The PIN is always there to type. The phone reads out its own Face ID question.

## Rollout and rollback

No server switch: the app offers it only while the server asks for a PIN (`withdrawal_pin`). To take it back, ship an app without it; the PIN goes on working.

## Consequences

- One small native part of our own, `modules/face-pin`. No new package.
- An app that is deleted can leave the kept PIN behind in the keychain. The next one never reads it: it uses only what it noted itself, and that note goes with the app.

## Validation evidence

- `apps/mobile/test/face-pin.ios.test.tsx`: 20 cases.
- `apps/mobile/test/face-pin.android.test.tsx`: 11 cases. `test/face-pin.kt`: which one the phone is said to use.
- **Not done:** a real iPhone, with a real face, a second face added, and the passcode taken off.

## Linked PRD requirements

Withdrawals; the withdrawal PIN (ADR-0017); the phone app (ADR-0018).
