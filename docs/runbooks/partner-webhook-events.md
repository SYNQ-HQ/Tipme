# Partner webhook events: what Bachs sends and what TipMe does

A reference for staff and builders: every webhook event type in the partner's docs, and what TipMe does
with it. Source: docs.bachs.io (llms.txt, `guides/webhooks/overview` and the event pages), read 11 Dec 2026. Code: `packages/payments/src/bachs/webhooks.ts` (reading) and `apps/api/src/webhooks/webhook.service.ts`
(routing).

## How an event is handled

1. The API checks the signature (`X-Bachs-Signature-V2`, else the old header). A bad signature gets 401.
   Then it reads the event:
   - an event it can't read gets 400, which stops the partner retrying;
   - a type TipMe doesn't use is answered `ignored` with 200.
2. **Whose account it is about:**
   - An event with a top-level `account` field is about that **connected account**: a page's own
     payments (direct tips), its payouts and its setup.
   - An event with no `account` field, whose `organization_id` equals `BACHS_PLATFORM_ORGANIZATION_ID`,
     is about **TipMe's own account**: You collect tips, You collect gifts, Pro.
   - **If that setting is empty or out of date, TipMe's own events are read as a connected account's.**
     They match no tip, are stored as unmatched, and are still answered 200, so the partner never
     resends them. The worker's read-back still confirms each payment 2–3 minutes later, so the money
     is right but slow. This was the cause of the slow staging gifts on 11 Dec 2026. The fix is in
     [staging-setup.md](staging-setup.md#bachs-sandbox-webhook-endpoint).
3. **An event never decides a payment.** It only prompts TipMe to read the payment back from the partner,
   and the read-back decides. If the read-back still says pending (for example, no fee yet), the event is
   answered 200 and the worker's reconcile job finishes it. The job runs every minute and picks up
   payments at least 2 minutes old.

### Delivery rules (partner docs)

- **Success:** any 2xx within **10 seconds**. A slower answer counts as failed, even if TipMe finished the
  work. Delivery is idempotent on the event `id`, so a retry is harmless.
- **Retried:** a timeout, an unreachable endpoint, 5xx, 408 and 429, up to 5 tries in total (about 1 min,
  5 min, 15 min and 1 h apart).
- **Not retried:** any other 4xx (such as 400 or 401) and redirects.
- **Disabled:** after 72 hours of failures, the partner turns the endpoint off ("consecutive_failures").
  It warns by email at 24 hours.
- **`event_source` on the endpoint:**
  - `account`: TipMe's own account only. This is the default.
  - `connect`: connected accounts only.
  - `all`: both. **TipMe needs `all`.**
- **Order isn't guaranteed.** The docs don't say whether `checkout.completed` or `collection.succeeded`
  comes first for a paid checkout. TipMe doesn't depend on the order, because each event only prompts a
  read-back.

## A normal payment

| Outcome                          | Events sent                                                                                                                                               |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Paid checkout (card or transfer) | `checkout.completed` and `collection.succeeded`, in either order                                                                                          |
| Free checkout                    | `checkout.completed` only                                                                                                                                 |
| Failed attempt                   | `collection.failed`, sent once, for the first failure. The checkout stays open, so the payer can try again.                                               |
| Nobody paid in time              | `checkout.expired`. Expiry isn't always final: a bank transfer already on its way can still complete the checkout, and `checkout.completed` then follows. |

## Every event type

"Handled" means TipMe acts on it. "Ignored" means it is answered 200 and nothing changes.

| Event                                                        | When the partner sends it                                               | What TipMe does                                                                                                                                                                                                                                       |
| ------------------------------------------------------------ | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `checkout.completed`                                         | A customer finished a checkout                                          | Reads the payment back: confirms a direct tip (connected account), or a You collect tip, You collect gift or Pro purchase (TipMe's own account)                                                                                                       |
| `collection.succeeded`                                       | A payment was collected, including a bank transfer to a virtual account | Same as `checkout.completed`                                                                                                                                                                                                                          |
| `collection.failed`                                          | A payment attempt failed                                                | Reads back. A failed read-back marks the payment failed                                                                                                                                                                                               |
| `collection.underpaid`                                       | A crypto payment arrived short                                          | Read back like any payment event, marked for review. A payment that doesn't match the expected amount is never booked                                                                                                                                 |
| `checkout.expired`                                           | An open checkout lapsed unpaid                                          | **Ignored.** Reconciliation marks the checkout expired from its own read-back                                                                                                                                                                         |
| `refund.created`, `refund.paid`, `refund.failed`             | A refund started, was delivered, or failed                              | **Own account:** a refund TipMe asked for settles that tip refund or Pro refund. A You collect gift's refund is kept for staff. **Connected account:** settles a tip refund, or opens a "Refund or dispute reported" money issue                      |
| `dispute.created`, `dispute.updated`                         | A chargeback was raised or changed                                      | **Own account:** a You collect tip's dispute is modelled and its money recovered. A gift's dispute is kept for staff. Any other goes to Pro billing; a lost one ends the Pro month. **Connected account:** a "Refund or dispute reported" money issue |
| `payout.paid`, `payout.failed`                               | A withdrawal was delivered or failed                                    | Records the withdrawal's outcome (connected accounts)                                                                                                                                                                                                 |
| `payout.created`                                             | A withdrawal began                                                      | **Ignored.** TipMe already knows it started a withdrawal                                                                                                                                                                                              |
| `account.updated`                                            | A connected account's setup or access changed                           | Re-reads the recipient's account. Ignored for TipMe's own account                                                                                                                                                                                     |
| `capability.updated`                                         | A connected account's capability changed                                | Same as `account.updated`                                                                                                                                                                                                                             |
| `payment_method.saved`                                       | A card was saved during a TipMe checkout                                | Saves the card for Pro auto-renew, for opted-in customers only                                                                                                                                                                                        |
| `customer.subscription.created`, `.updated`, `.deleted`      | Partner-managed subscriptions                                           | **Ignored.** TipMe runs Pro renewals itself                                                                                                                                                                                                           |
| `invoice.created`, `invoice.paid`, `invoice.payment_failed`  | Partner invoices                                                        | **Ignored.** Not used                                                                                                                                                                                                                                 |
| `payout_destination.approved`, `payout_destination.rejected` | A payout destination was reviewed                                       | **Ignored.** See the gaps below                                                                                                                                                                                                                       |
| `conversion.completed`, `conversion.failed`                  | A currency conversion finished                                          | **Ignored.** Naira only                                                                                                                                                                                                                               |
| `customer.created`, `customer.updated`                       | Partner customer records changed                                        | **Ignored**                                                                                                                                                                                                                                           |
| `transfer.created`                                           | A transfer between TipMe and a connected account was created            | **Ignored.** Transfers are read back by the worker                                                                                                                                                                                                    |
| `app.deauthorized`                                           | A business disconnected from TipMe's app                                | **Ignored.** See the gaps below                                                                                                                                                                                                                       |
| `account.tasks_requested`                                    | The old Connect API only                                                | **Ignored.** Not sent on the new Connect                                                                                                                                                                                                              |

## Gaps worth deciding (not built)

- **`payout_destination.rejected`:** a recipient's bank account rejected in review is only noticed when a
  withdrawal fails. Acting on this event would let TipMe tell the person sooner.
- **`app.deauthorized`:** if a connected account leaves, TipMe learns only from later failed calls.
- **`checkout.expired`:** handled by reconciliation (minutes, not seconds). That is fine, because an
  expired checkout has no money.
- **Slow handlers:** the partner allows 10 seconds. Each payment event reads the payment back before
  answering. If the partner's read is slow, it can time out; the partner then retries, which is
  harmless.
