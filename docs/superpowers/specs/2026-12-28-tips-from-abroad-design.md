# Tips from abroad: design

28 December 2026. Screens: review board batch 19, approved by the owner 28 Dec 2026. The owner asked for the build the same day, after a positive answer from the payment partner (exact words not yet on file). Decision record: `docs/adr/ADR-0018-tips-from-abroad.md`. Built behind the switch `dollar_tips`, off everywhere.

## Owner's rules

- The supporter pays the card cost, said once, before paying: "Your $10 tip, plus a $1.16 card fee".
- The creator always receives naira. They never see a dollar balance or a rate.
- Card only, on TipMe's own page (`/pay/<tip>`), with the partner's single card box (its three-box form takes naira only).
- The smallest tip, the amounts and the card fee come from the server. There is no largest tip.
- Payment providers' names never appear in anything a person reads.

## What stays naira

The tip is a naira tip. `tip_quotes`, `tips`, TipMe's fee, the creator's net, earnings, limits, notices, exports and the developer API stay in NGN and keep their meaning. The dollar side is one row beside the quote:

`tip_dollar_charges` (one per quote, append-only)

| Column           | Meaning                                                   |
| ---------------- | --------------------------------------------------------- |
| `quote_id`       | primary key, FK `tip_quotes`                              |
| `currency`       | `USD` (check)                                             |
| `tip_minor`      | the tip in cents, above 0                                 |
| `card_fee_minor` | cents, 0 or more                                          |
| `total_minor`    | check: tip + card fee                                     |
| `rate_minor`     | kobo for one dollar, above 0                              |
| `setting_id`     | FK `dollar_tip_settings`: the settings it was priced with |
| `created_at`     |                                                           |

A trigger refuses a row whose quote is not `collect`, not NGN, has an app fee, a share agreement or a team, or whose `tip_quotes.tip_minor` is not the converted amount.

**Naira value:** `floor(tip cents × rate_minor ÷ 100 ÷ 100) × 100` kobo: whole naira, rounded down. $10 at ₦1,485.00 is ₦14,850. It is fixed when quoted and never recomputed. TipMe's fee and the net are then priced by today's `priceTip` on that naira amount. The creator's own naira minimum does not refuse a dollar tip; the dollar minimum applies.

**Card fee:** the smallest whole cent `f` for which `tip + f − cost(tip + f) ≥ tip`, where `cost(x) = ceil(x × rate_bps ÷ 10000) + fixed`. With 6.5% and $0.43 a $10 tip has a $1.16 fee. The card's country isn't known until it is typed, so everyone is quoted the higher cost.

## The rate

The app reads it by itself (owner, 28 December 2026: always the latest rate when someone tips; nobody types one in). It comes from the payment partner, because that is who will exchange the dollars: a rate from anywhere else is not one TipMe would get.

- **Reading:** a new provider call, `readExchangeRate({ from: 'USD', to: 'NGN' })`, made from the partner's conversion quote (`POST /v1/conversions/quotes` for $100.00, `exchange_rate`), the rate TipMe's dollars would really be exchanged at. Nothing is ever made from that quote, so it moves no money. The answer is checked: the right pair, a positive decimal, not expired.
- **When:** as a dollar tip is quoted. A reading younger than 5 minutes is used again, so many supporters at once don't each ask. The call is made outside any database transaction, with a 5 second limit.
- **Kept:** `dollar_rate_readings`, append-only: provider, environment, `rate_minor` (kobo for one dollar), when it was read. The charge names the reading it used.
- **No answer, no guess:** if it can't be read, that quote answers `DOLLAR_TIPS_CLOSED`. An older reading is never used instead.
- **A wild answer:** a reading more than 10% away from the last good one of the past 24 hours is not used. Quotes answer `DOLLAR_TIPS_CLOSED` and one money issue, `dollar_rate_jump`, is raised. Readings from before the settings in force are not compared, so staff accept a real jump by storing the settings again.

## Settings

`dollar_tip_settings`, append-only, no coded default and no seed, copied from the `app_fee_cap_settings` pattern: `card_rate_bps`, `card_fixed_minor` and `min_minor` (cents), `cushion_bps` (0 to 500), `effective_from`, `set_by`, `approved_by`, `reason`. A change is the serious action `dollar_tips.change` (`fees.manage`, second person). They change only when the partner's prices do, so they don't expire. The suggested amounts are the minimum × 1, 2 and 5.

`cushion_bps` is taken off the partner's rate before a tip is converted, for the days between the tip and the exchange: `floor(reading × (10000 − cushion) ÷ 10000)`. How big it is, or none, is the owner's to choose.

With no settings in force, dollar tips are closed, and `dollar_tips` cannot be turned on (`DOLLAR_TIPS_NOT_SET`).

## When a page offers dollars

All of these: `dollar_tips` on, `own_checkout` on, `public_redesign` on (the approved screens), a setting in force, and the recipient's tips are collected by TipMe. Not offered on a business membership's tip, a team tip, the tip box, or a developer app's checkout. If the page showed it but it has closed since, the quote answers `DOLLAR_TIPS_CLOSED` and the page says "Dollar tips are closed right now".

## Paying

The attempt opens an embedded checkout priced in USD for `total_minor`, methods `['international_card']` (the partner's `USD_CARD`), TipMe bearing the partner's fee. Never the hosted page: if our page can't open it, it fails and says so. `payment_attempts.method` stays `card`.

A payment is booked only when the partner's own record says USD, exactly `total_minor`, with a fee in USD. Anything else is a mismatch, held as today. The naira path keeps comparing naira exactly as now.

## The books

A ledger transaction has one currency, so a dollar tip posts two, in the payment's own database transaction. Two new accounts: `currency_exchange` (TipMe's, one per currency: dollars owed to the exchange, naira expected from it) and `awaiting_exchange` (per person, NGN, an asset: their share while it is still dollars).

`payment.<attempt>.usd`, in USD:

|                          | Debit              | Credit   |
| ------------------------ | ------------------ | -------- |
| `platform_clearing`      | total − actual fee |          |
| `provider_fee_expense`   | actual fee         |          |
| `provider_fee_recovered` |                    | card fee |
| `currency_exchange`      |                    | tip      |

`payment.<attempt>`, in NGN (the key every reader of a paid tip already uses):

|                              | Debit     | Credit            |
| ---------------------------- | --------- | ----------------- |
| `awaiting_exchange` (person) | net       |                   |
| `currency_exchange`          | tip − net |                   |
| `platform_fee_revenue`       |           | TipMe's fee       |
| `provider_fee_recovered`     |           | quoted processing |
| `recipient_payable` (person) |           | net               |

`held_for_recipients` is **not** touched here: that account must equal naira really at the partner. The balance leaves `awaiting_exchange` out of available and counts it in "On its way".

**Exchanging.** An exchange is always for a batch of whole tips, so nothing is ever split or guessed. `nextDollarExchange` returns the oldest paid, unexchanged dollar tips and the exact dollars they still hold (a refunded tip holds only what was not refunded). `recordDollarExchange` takes that batch, the exact dollars, the naira received and the partner's reference, and books it once per reference; dollars that differ from the batch are refused.

- USD: debit `currency_exchange`, credit `platform_clearing`, for the dollars.
- NGN, one posting for the batch, where V is the naira promised for it and N the naira received: debit `held_for_recipients` (each person) their net, credit `awaiting_exchange` (each person) their net, credit `currency_exchange` V − the nets, debit `platform_clearing` N − the nets (a credit when negative), and the difference V − N to `exchange_difference` (TipMe's gain or loss, a third new account). The creator's naira never changes.
- Each tip's share transfer is scheduled in the same transaction, by today's rules, from the moment of the exchange.

**Who makes it (31 December 2026).** The worker, once an hour, through the partner's conversions (`runDollarExchange`). No screen and nothing for staff to press. It doesn't look at the switch: a tip already paid is always seen through.

1. If an exchange is open, its outcome is looked up and nothing else is asked for.
2. Otherwise it takes the oldest whole tips whose dollars are available at the partner now, less what refunds still have to give back. It never asks for more than is there.
3. It asks for a quote for exactly those dollars. A rate more than 10% from the last good one exchanges nothing and raises `dollar_rate_jump`, as for a tip.
4. It writes down what it is about to ask for (`dollar_exchange_requests`, and the tips in it), under the tips' locks. One can be open at a time; the database refuses a second.
5. It asks for the exchange. When it is made, it is booked and the request is `done`.
6. A plain refusal, or an exchange the partner says failed, is `refused`: nothing moved, and the tips go in the next one.
7. No answer is never "no". The request stays open and is looked up by the partner's id, or by its quote through the whole list. Only when the list has been read to its end, an hour on, without it, is it `refused`. After a day without an outcome staff are told (`collect_recon_mismatch`).

While a tip is in an open request, a refund or a lost dispute of it waits: the exchange is booked for exactly the dollars the tip held. A refund asked for meanwhile holds the creator's share from the moment it arrives.

A refund of a tip that was already exchanged is paid from TipMe's dollar balance, so TipMe keeps a small amount of dollars there.

`dollar_tips` can still be turned on only on a copy with pretend or sandbox money; where live payments are possible it answers `DOLLAR_EXCHANGE_NOT_READY` until the owner says the exchange has been tried and may be used.

A daily check raises one money issue, `dollars_waiting`, when a paid dollar tip has waited more than 5 days for its exchange.

## Money back

- **Refund:** the tip less TipMe's fee, as for naira, in dollars: `floor(tip cents × net ÷ naira tip)`. $10 at 5% gives $9.50. The card fee isn't returned to TipMe and isn't returned to the supporter; the receipt says "TipMe's fee and the card fee are kept". Sent to the partner in USD, and booked only when the partner's paid refund says USD and that amount. A refund event whose currency differs from the charge's is held for staff, never booked: today's reader drops the currency, and that is fixed for every refund.
- **Books, USD:** credit `platform_clearing`, debit `currency_exchange`, for the dollars refunded.
- **Books, NGN, not exchanged yet:** debit `recipient_payable`, credit `awaiting_exchange`, for the net. No naira ever arrived, so nothing else moves.
- **Books, NGN, already exchanged:** the net leaves the creator as it does now (from held, or by a transfer back), and stays with TipMe: debit `platform_clearing`, credit `currency_exchange`.
- **Dispute:** compared in cents with the dollar charge. The naira held is the creator's net × disputed cents ÷ total cents, rounded up, never above the net. Lost: that naira leaves the creator, the dollars leave `platform_clearing`; TipMe bears the card fee, its own fee and the dispute fee.

## What each reader shows

- Quote, tip status, pay view: `charge?: { currency: 'USD', tipMinor, cardFeeMinor, totalMinor }`, absent on a naira tip. Refunded: `charge.refundedMinor`.
- Public tip page: `dollars?: { minMinor, amountsMinor }`, absent when not offered.
- Creator's Tips and One tip: `fromAbroad: true`; the list filter `abroad`, and `hasAbroad` so the chip shows only when there are some. No rate, no dollars.
- Developer API and exports: unchanged, in naira.
- Ops tip page: the dollar charge, the rate and whether it has been exchanged.

## Not in this slice

Pounds, euros and other currencies; gifts from abroad; Pro; crypto; the phone app; guessing where someone is.

## Must be true before the switch goes on in production

1. The partner's written answers are on file and match this design.
2. The owner's sandbox check passes.
3. The exchange step passes the owner's sandbox check (A9 and A10), and has been tried with a small real amount.
4. A lawyer has answered whether receiving money from abroad for others changes what TipMe must register or report.
5. `own_checkout` is on and settled there.
6. The limits on card tries have been looked at for cards from abroad: a stolen card costs TipMe a $15 dispute each time.
