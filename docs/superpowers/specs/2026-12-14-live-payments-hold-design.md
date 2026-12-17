# Live payments hold — design

Status: owner-approved choices, 14 Dec 2026 (answers recorded below). This is a product control, not a regulatory approval.

## Why

Today, "live payments" are a server setting (`PAYMENTS_LIVE_ENABLED`, `LIVE_CHECKOUT_HANDLES`), so changing them needs a restart. The owner wants an emergency stop staff can use from admin, as the admin reference shows: on Overview, "Live payments — Checkout open to everyone. Hold to change.", and on the Switches list.

## Owner's answers (14 Dec 2026)

1. **What it holds:** all new money in. While the switch is off, tip, Pro and Giving checkouts close. Payments already started still finish (webhooks, confirmations). Withdrawals and refunds keep working.
2. **Who flips it:** one staff member can turn it off straight away, with a Why and a fresh code. Turning it back on needs a second person, like other money switches.
3. **It can only close.** The server settings still decide whether live payments are possible at all and for which pages. With the switch on, checkout behaves exactly as today.

## Goals

- A new feature switch, `live_payments`, that is a money switch. It is labelled "Live payments" and described as "Checkout for tips, Pro and Giving. Off closes every new payment at once; payments already started still finish."
- It is seeded **on** everywhere, so nothing changes when it ships.
- While it is off:
  - every route that starts a tip checkout refuses with the same "closed" state tip pages already show ("Tipping opens soon");
  - every route that starts a Pro checkout or charge refuses the same way;
  - every route that starts a Giving gift checkout refuses the same way.
  - Pro auto-renew charges due while it is off wait and are tried again after it is back on. They are not lost or failed.
- Turning it off is one person: Why plus fresh code, no second person. Turning it on goes through today's serious-action path with a second person. Both directions are audited, with history.
- A failed switch read follows today's money-switch rule: keep the last value read, else the code default. For this switch the default is closed, which is the safe direction.

## Non-goals

- No Withdrawals hold. The reference also draws one; that is a separate decision.
- No change to `PAYMENTS_LIVE_ENABLED` or `LIVE_CHECKOUT_HANDLES`, or to how they work.
- No change to webhooks, confirmations, refunds, withdrawals or ledger entries.

## Anti-goals

- Never open checkout where the server settings keep it closed.
- Never lose or double-charge a payment that was already started.
- Never name the payment partner to users.

## Approach

Extend the existing feature-switch system (`FEATURE_SWITCHES`, `setFeatureSwitch`, the serious action `feature_switch.set`). Checkout code then reads `featureOn('live_payments')` next to its existing live check in `checkout.service.ts`. The same applies to the Pro and Giving checkout paths.

Rejected:

- **A separate hold table:** it would duplicate the switch history, audit and admin list.
- **Flipping the server setting through admin:** that needs a restart and can open payments, not only close them.

The one new rule is in the approval path: for `live_payments` only, a change to **off** runs at once for the asking staff member (fresh code and Why still required), and a change to **on** keeps the second-person request.

## Where it shows

- **Admin Switches page (today's and the poster):** listed with the Money tag, like other switches.
- **Today's Overview:** the live-payments line also reflects the hold.
- **Poster Overview (#474 stack):** the reference's row "Live payments — Checkout open to everyone. Hold to change." becomes a hold switch. That row is added on the admin stack after this PR merges, not here.

## Left to the builder

- Where exactly each checkout entry point checks the switch.
- The exact refusal codes, reusing the existing closed or not-live codes where they exist.
- Whether a migration or seed is needed for the new key. If one is, check migration journal timestamps (see the drizzle note in AGENTS or the memory on 0158/0159 clashes).
