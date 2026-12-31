# ADR-0023 — TipMe's widgets on the Home Screen

Date: 2026-12-30
Status: PROPOSED. The owner asked for them to be built on 30 December 2026.
Owners: Product (owner), Engineering

This is a product decision, not a legal or store approval. D-02, D-04, D-06, D-07 and D-11 stay OPEN.

## Context

The approved board (batch 20) has three widgets: what today's tips brought, the person's QR code, and the newest note. Apple runs a widget apart from its app, with its own storage and its own place in the Xcode project. A widget is on a screen other people can see, and it shows a picture made earlier, not a live page.

## Options considered

- **The widget asks the server itself.** Always fresh, but it needs the person's sign-in, in a second place, for something that only shows a number.
- **`expo-widgets`.** One more package, new and still changing, to write three small views in JavaScript.
- **The app reads, and leaves what the widgets show in a place both can reach.** Chosen. Three views in Swift, and a small native part of our own.

## Decision

1. **A widget never has the sign-in and never asks the server.** The app reads the day and leaves five things: when it was read, how many tips, how much, the newest note and who wrote it. And the picture of their code.
2. **No new server route.** The app reads `/v1/me/tip-totals` and `/v1/me/tips`, which Tips already uses.
3. **The app reads when it opens, when a tip comes, and when it is left.** With a widget placed, the phone may also wake TipMe now and then; the phone decides when.
4. **An old figure never passes for a new one.** After three hours it says "by 14:05". After midnight in Lagos it says "Yesterday", then the date.
5. **Amounts hidden in TipMe are hidden there.** The figure isn't left there at all, and amounts inside a note are taken out before it is.
6. **Nothing shows on a locked phone.** The widgets' files are locked with the phone, and the widgets aren't offered for the Lock Screen or StandBy.
7. **Signing out empties them at once.** They then say "Open TipMe to start".
8. **iOS 17 and later.** The app still runs on iOS 16.4, without widgets.
9. **The Xcode part is added by our own build step** (`plugins/widgets.js`), because the `ios` folder is made again at every build.

## Android (added 31 December 2026, asked for by the owner)

An Android widget runs inside its own app, so three things differ:

- **It may ask the server itself,** when the phone wakes it, about every half hour, and never with no widget placed. It uses the app's own sign-in where the app already keeps it; nothing copies it anywhere. It reads `/v1/me/tip-totals` and, for the balance, `/v1/me/withdrawal-quote`. Both were already there.
- **No note and no supporter's name** is kept for a widget: only today's tips, what can be withdrawn, and the picture of the code.
- **No new package, app ID or shared group.** The widgets are a small native part of our own (`modules/home-widgets/android`).

Rules 4, 5 and 7 are the same. Holding TipMe's icon offers My QR, Withdraw, Tips and Share link, only while someone is signed in. Each opens the page a person would open by hand; none moves money.

## Financial, security, privacy and accessibility impacts

- **Money.** Shown, never moved. The figure is the server's own for today, after fees.
- **Security.** No sign-in, PIN or bank detail is in the shared place.
- **Privacy.** A supporter's name and note are now also in the phone's shared storage, only on that phone and in no backup. Whoever sees the unlocked Home Screen can read them, so nothing shows until the person places a widget.
- **Accessibility.** Each reads out as one sentence, and its words grow with the phone's text size.

## Rollout and rollback

No server switch: a widget is there when the person places one. To take it back, ship an app without `plugins/widgets.js`; the phone removes them.

## Consequences

- The store build needs the shared group `group.xyz.usetipme.app` and a second app ID, `xyz.usetipme.app.widgets`, in Apple's account.
- `Kept.swift` is used by both sides: the build step copies it, so there is one file to change.

## Validation evidence

- `apps/mobile/test/widgets.swift`: the words, midnight, hidden amounts and what is left after signing out, run on a Mac by `test/widgets.test.mjs`.
- `apps/mobile/test/widgets.ios.test.tsx`: when the app reads, and the code.
- `apps/mobile/test/widgets.kt`: the same for Android's words.
- **Not done:** a real iPhone, and the phone waking TipMe by itself.

## Linked PRD requirements

Dashboard; tips; QR codes; the phone app (ADR-0018).
