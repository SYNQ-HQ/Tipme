# ADR-0024 — One set of screens for both phones

Date: 2026-12-31
Status: PROPOSED. The owner approved Android's look and the order to build it in on 30 December 2026.
Owners: Product (owner), Engineering

This is a product decision, not a legal or store approval. D-02, D-04, D-06, D-07 and D-11 stay OPEN.

## Context

The iPhone app was drawn first (#690, #691): its own screens stood beside older shared ones, which Android used. Android's
own drawings were then approved. They have the same pages, words and steps as the iPhone's, with Material's bars,
buttons, sheets and movement in place of Apple's.

## Options considered

- **A third set of screens, for Android.** Free to differ anywhere, but every later change would be made twice, and one of
  the two would be forgotten.
- **Google's ready-made parts.** True Material, but on a slowed-down phone they took far longer to draw than ours.
- **The iPhone's screens become the shared ones, and only the parts differ.** Chosen.

## Decision

1. **One list of pages and one file per screen**, in `apps/mobile/src`. The older shared screens are deleted.
2. **What looks different is in the parts**: bar, tabs, sheet, list, field, menu, question, switch. `x.ios.tsx` is the
   iPhone's, `x.tsx` beside it Android's, and both offer the same names.
3. **A screen has a twin only where the drawings really differ.**
4. **Reads, rules and what is sent are never in a twin.** They stay shared with each other and with the website.
5. **Each phone has its own type check**, and a test holds the list of what the iPhone's leaves out.
6. **Tests run as both phones**, unless a file is named for one.

## Rationale

A fee, limit or sentence is changed once and is right on both. What people know from the rest of their phone is where they
expect it.

## Financial, security, privacy and accessibility impacts

- Money: none. The server decides every amount, fee, limit and result, as before.
- Security: the fingerprint is in ADR-0022, the widgets in ADR-0023. Nothing else changes.
- Privacy: the server keeps when a person first opened the app, to ask them once what they think of it.
- Accessibility: targets are at least 48 on Android, words can be twice the size, and what an icon does is always named.

## Rollout and rollback

No app is in a store. Going back means going back to an older build; the server's additions do no harm to one.

## Consequences

- A change to a shared screen changes both phones, so its tests run as both.
- A part offered on one phone must be offered on the other, even where it does nothing there.
- A drawing for one phone alone needs a reason to differ, not only a wish.

## Validation evidence

- `apps/mobile/test/two-phones.test.mjs`: the two lists agree, and no shared page asks an iPhone for something.
- 31 December 2026: types and lint clean; as Android 1,214 tests pass, 17 skipped; as iPhone and iPad all pass.
- Seen on a practice phone and tablet and in the simulators. Tries on real devices go on.

## Linked PRD requirements

None. The phone app came after the PRD (ADR-0018).
