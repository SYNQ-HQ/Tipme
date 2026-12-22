# Paying on TipMe's own page

Date: 22 Dec 2026. Status: APPROVED to build by the owner, 22 Dec 2026 ("approve PY1 to PY5 with your picks"), after the owner's sandbox run. Picks: card chosen first; one line says why the email is asked; changing from transfer to card asks "Have you sent the money?" first.
This is a product decision, not a regulatory approval.

## Intent

Today a supporter leaves TipMe to pay on the payment partner's hosted page. From the API it is worse: site → TipMe → partner. The supporter should pay on one TipMe page, in the creator's style, by card or bank transfer.

## Goals

- One TipMe payment page for tips and API checkouts first, then Giving and Pro.
- Card numbers never reach TipMe's code or servers.
- Money rules unchanged: price, fee and success come only from the server and the partner's signed events.
- Nobody is ever stuck: where the partner's fields can't load, the hosted page is used, as today.

## Non-goals

Foreign cards and currencies, saved cards and auto-renew, a second payment provider, paying inside another site's frame (the tip button still opens TipMe).

## What the partner offers (docs and browser script read 22 Dec 2026)

- `POST /v1/checkout-sessions` with `ui_mode: "embedded"` returns `client_secret`, and `checkout_url` is `null`. **An embedded payment can't be turned into a hosted one later.**
- Their script draws card number, expiry, CVC and the bank's PIN or code step in frames on their own address. The script makes no network calls from our page.
- Bank transfer has no frame: we receive the bank, account number, name, amount and expiry, and draw them ourselves.
- **An email is required** before a payment can be confirmed, and can't be changed once saved.
- One open payment per reference. Switching method reuses it; an attempt already under way must be cancelled first, and the partner may refuse.
- The script can't be pinned to a fixed version (4-hour cache, same address for new versions).
- One-time payments only.

Seen in the sandbox, 22 Dec 2026, on TipMe's own account:

- An embedded payment opens (201), and the same key returns the same one.
- A second payment with the same reference is refused while the first is open.
- **Reading the payment returns its `client_secret` again**, so TipMe does not need to store it.
- The three card boxes load and take our colour under the strict policy in "Safety". They draw their own labels, so ours must not repeat them.
- **Paying works** (owner, 22 Dec 2026, 10:54 to 10:59 AM Lagos). The morning's failure, HTTP 500 on the partner's price request, did not come back; the partner did not say what changed. By card with TipMe collecting: `confirm()` answered "succeeded" after 8.7 s and the partner's own record says completed, succeeded (`chk_eug04EcUHEPEAFhS`). By bank transfer with the partner's example: account details drawn on our page, "succeeded" 6 s later, and the record agrees (`chk_YlLOFQLq31PTPdAi`).
- **A declined card, then a transfer, on the same payment** (`chk_0peInUsPaZkQyh2b`, TipMe collecting, 11:08 AM): the partner said "Your bank or wallet provider declined this payment. Try again, contact them, or use another payment method.", sent `failed` and emptied the card boxes; the supporter then chose bank transfer and it succeeded, with no new payment and no cancel. The page showed success; the partner's record was not read for this one.
- The partner's amount has 18 decimals and its time is UTC, so TipMe must format both itself.
- The `succeeded` event also fires when a paid payment is reopened after a reload. It is for the screen only; money still comes from the signed webhook.
- **Pay must be hidden once a payment has succeeded.** Pressed again, the partner answers "Complete the payment details first", which reads like a failure to someone who has paid.
- Pay takes 7 to 9 s by card, so the button needs a clear working state.
- Reading a paid payment says `payment_status: succeeded`; the webhook says `paid`. TipMe's adapter already accepts both on a read.
- The return address must be public: localhost is refused, so local development needs the pretend partner or a public address.

Still to see (`docs/runbooks/own-checkout-sandbox-check.md`): reload during an open transfer, cancelling an open transfer to switch, and whether it works on a creator's own partner account.

## Approaches

|                                  | What                                                                               | For                                                                                                 | Against                                                                                                         |
| -------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **A. Own page (recommended)**    | A page at `/pay/<tip>` with our design; card fields and bank step from the partner | One place for every kind of payment; the partner's script loads only there; the tip page stays fast | A new page and a small change to when the payment is opened                                                     |
| B. Fields on the tip page itself | Pay without any page change                                                        | One step fewer                                                                                      | The partner's script and a looser security policy on every public page; must be rebuilt for API, Giving and Pro |
| C. Their ready-made widget       | Their method picker inside our page                                                | Least code                                                                                          | Their look for bank transfer too; little of ours                                                                |

## Design (A)

**1. Opening the payment.** Making the tip and opening the partner's payment become two steps:

1. `POST /v1/tip-intents` makes the tip as today. With the switch on, `checkoutUrl` is `/pay/<tipId>` and nothing is opened at the partner yet.
2. `/pay/<tipId>` loads the partner's script, then calls `POST /v1/tips/:id/payment` with the receipt token and `ui: "embedded"`. If the script does not load within 8 seconds, it sends `ui: "hosted"` and goes to the hosted page.

The first answer is fixed on the attempt under today's claim, so two tabs or a retry can't open two payments. All of today's refusals still apply (live payments hold, page paused, quote expired, account changed). Callers keep following `checkoutUrl`, so the tip form and the API checkout page need no change in how they send people.

**2. The secret.** It lets a browser pay one fixed payment until it expires. TipMe does not store it: on a reload or a return from the bank, the API reads the payment from the partner again. It is given only to a holder of the receipt token and never logged. No migration.

**3. The page.** Who the tip is for and the amount, email, card or bank transfer (only the methods the amount allows, as today), one Pay button.

- **Email:** typed here and sent from the browser straight to the partner. TipMe does not store it. Copy says it is for the payment.
- **Bank transfer:** our own screen with copy buttons, time left, "I've sent it" and "Use another way to pay".
- **Bank step:** the PIN or code box appears in place.
- **Going back:** an attempt under way is cancelled first. If the partner refuses, the page stays and says the payment may still arrive.
- **Finished:** the receipt page `/tip/<tipId>`, whose state comes from the server as today. The browser's own "succeeded" only shows "Confirming".
- Works with a keyboard and screen reader, honours reduced motion, not indexed.

**4. Safety.**

- The partner's address is allowed only on `/pay/…`, in `script-src` and `frame-src`. The page is always opened with a full load, because Next.js keeps the first page's policy.
- On that page `connect-src` allows only the payment and tip-status calls, so a tampered script could not reach the rest of the API.
- The separate card fields are used, not the combined box: the partner's script lets the combined box move the whole tab to another address.
- To ask the partner before launch: the security self-assessment they expect from us with these fields, and notice of script changes.

**5. Switch.** `own_checkout`, money, off by default. Off, everything is as today; payments already opened finish the way they started.

**6. Board.** Screens PY1 to PY5 (39 states, phone and desktop) are in the design artifact at `#/pay`, version 1797935126-90d5, 22 Dec 2026. Approved by the owner the same day. The PIN and code boxes are drawn from the partner's docs, not seen in the sandbox.

## Order of work

| Step | What                                                                                               | Needs             |
| ---- | -------------------------------------------------------------------------------------------------- | ----------------- |
| 0    | Sandbox check                                                                                      | The owner runs it |
| 1    | Provider and API: two-step opening, secret read back from the partner, switch; pretend partner too | Step 0 passes     |
| 2    | The page, for tips and API checkouts                                                               | Board approved    |
| 3    | Staging with sandbox money: card, code, declined, transfer, reload, back, blocked script           | Steps 1 and 2     |
| 4    | Production, switch on by the owner                                                                 | Partner's answers |
| 5    | Giving, Pro and Business Pro one-off payments                                                      | Step 4 settled    |

**Only tips TipMe collects use the new page for now.** Paying on a creator's own partner account was never confirmed in the sandbox, so those tips keep the hosted page until it is. The mode is already fixed per tip.

## Tests that must exist

Two tabs opening one tip; the same request twice; hosted after embedded was chosen, and the reverse; reload during a transfer; the browser says paid but no signed event; the signed event arrives with the page closed; the hold turned on between the tip and the payment; a wrong receipt token; the secret in no log; the policy on `/pay` and unchanged everywhere else.

## Not known yet

- Whether fees are the same as on the hosted page. The partner's fee page makes no difference between them.
- What supporters see today for email on the hosted page, so we can tell if ours is an extra step.
