# Referral links: device signal collisions (spec §5)

Measured 8 Dec 2026 with `collectDeviceSignals` (`apps/web/src/lib/device-signals.ts`) on the build machine
only. The hash prefix below is the first 8 hex characters of a plain SHA-256 of the signals (sorted keys),
not the server's keyed HMAC, so it can be compared across rows here and nothing else. No raw signal is
recorded in this file.

| Device                                                                           | Hash prefix | All three of canvas, WebGL, audio read? |
| -------------------------------------------------------------------------------- | ----------- | --------------------------------------- |
| Desktop Chromium on the build Mac (headless)                                     | `721a493c`  | yes                                     |
| Desktop WebKit on the build Mac (headless; the Safari engine, not Safari itself) | `364890aa`  | yes                                     |
| Chromium emulating a Pixel 7 (emulation, not a phone)                            | `c7c2caf4`  | yes                                     |
| The same emulation again in a new browser context                                | `c7c2caf4`  | yes                                     |
| WebKit emulating an iPhone 14 (emulation, not a phone)                           | `ba0ad348`  | yes                                     |
| The same emulation again in a new browser context                                | `ba0ad348`  | yes                                     |

## What this shows

- The four different configurations gave four different hashes: no collision between desktop Chromium,
  desktop WebKit, the Pixel 7 profile and the iPhone 14 profile.
- Two runs of the same configuration gave the same hash (stable, which is what makes a device mark findable).
- Two runs of the same emulated phone collide, as expected: they are the same machine presenting the same
  profile. That is also what two look-alike real phones of one model may do, which is the spec's main risk. The
  emulation cannot tell us whether two real phones of the same model differ in their canvas, WebGL or audio
  output. **Nothing is claimed for real look-alike phones.**

## Not tested (nothing is claimed for these)

- Two real phones of the same model.
- A real iPhone in Safari (including its limited-fingerprinting modes).
- Chrome on a real Android phone.
- Desktop Chrome (headed), desktop Safari and Firefox (Firefox is not installed on the build machine).
- Browsers in private or strict-privacy modes, which may blank canvas, WebGL or audio reads.

## What the server does and does not catch (read this before turning on `referral_device_match`)

- A hash that matches the marks of two different codes is treated as no device-basis referral and flagged
  `device_collision`. That needs two codes' marks to meet.
- A mark that already credited one account and then matches a second account is flagged `mark_reused`
  (device-basis attributions only).
- `device_collision` is raised only when the referral attached by cookie or by a typed code. A pure device
  match does not raise it.

**What is not caught.** Phone A opens X's link and leaves a mark. Phone B, the same model, never opened any
link, then signs up. B's signals match the single mark, so B is credited to X with basis `device` and **no flag**:
there is only one code, so no `device_collision`, and B is the first account on that mark, so no `mark_reused`.
The credit is wrong and nothing marks it. Only a later third look-alike sign-up on the same mark would be
flagged `mark_reused`. So a collision between look-alike phones can cost a **wrong credit**, not only a missed
device match. The measurements above cannot say how often this happens for real phones; that stays unmeasured.

The remaining devices should be measured with a local stack and `REFERRAL_DEVICE_MATCH` on, and this risk
accepted or reduced (for example by crediting device-basis referrals only after review), before the switch is
turned on in production.
