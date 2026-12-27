# Plan: tips from abroad, tipping someone who isn't on TipMe, and gifts on our own page

28 December 2026. For the owner to decide on. **PROPOSED: nothing here is built or approved.** Each part needs its own yes, and each starts with screens on the review board.

## In short

| Part                                  | What to build first                                                                      | What it waits for                                             |
| ------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 1. Gifts on our own payment page      | The tip payment page, for gifts TipMe collects                                           | Our own payment page working in production for tips           |
| 2. Tipping someone who isn't on TipMe | An invite link the supporter sends. No money moves until the person has a page           | Your yes to the screens                                       |
| 3. Tips from abroad                   | International cards only. The supporter sees and pays the extra cost; creators get naira | A sandbox check, the partner's answers, and who pays the cost |

I'd build them in that order. Part 3's sandbox check and questions can start now, because the answers take longest.

## 1. Gifts on our own payment page

**Today.** A giver leaves TipMe to pay on the partner's page. Tips can already be paid on our own page. That is on in staging and off in production.

**Build.** Use the same page for gifts: the organisation's name and picture, the category, the amount, card or bank transfer, then the gift receipt.

**Rules that stay.**

- The giver pays exactly the amount they chose, and a refund gives back the whole gift. So there is no fee line and no refund line.
- Card shows only when the fee covers the card's cost, as now. Bank transfer always shows.
- Only a signed message from the partner marks a gift as paid.

**Only gifts TipMe collects.** Gifts paid straight to an organisation's own partner account keep the partner's page, as those tips do: paying there on our page was never proven in the sandbox.

**Steps.**

1. Draw the screens: choosing how to pay, paying, waiting for a transfer, declined, paid, on a phone and a computer.
2. Open a gift's payment from our page, with the same protections as tips: one payment per gift, safe in two tabs, and the partner's secret never stored or logged.
3. The page itself, behind its own switch, off.
4. Try it on staging with sandbox money: card, declined card, transfer, reloading during a transfer, going back.

**Needs from you.** The own payment page switched on in production for tips first, and settled there.

## 2. Tipping someone who isn't on TipMe

**Today.** A tip can only go to someone with a page.

**Build first: an invite that holds no money.**

1. On a page that doesn't exist, or from the supporter's own menu: "Invite someone to get a tip". They type the person's name and an amount.
2. TipMe makes a link. The supporter sends it themselves, on WhatsApp or anywhere else.
3. The person opens it: "Ngozi wants to tip you ₦5,000. Make your page to get it."
4. When their page is ready, the supporter is told, and pays as normal.

**Why the supporter sends it, not us.** "Someone has money for you, click here" from TipMe looks like a scam email, and anyone could use us to send spam. A link from a friend has neither problem, and we never hold a stranger's email address. An emailed version can come later.

**Rules.**

- The page never says money is waiting, because none is.
- The link ends after 14 days, or once it has been used. A supporter can have 10 open at once.
- To be told when the page is ready, a supporter without an account can leave an email. It is deleted when the invite ends.
- The name and amount are the only words a supporter can add, so the link can't carry a message.

**Not now: taking the money first.** It would mean holding money for people who never agreed to it, refunding what nobody claims, and paying the payment cost on each refund (the partner keeps its fee). A lawyer and the partner should agree in writing first. If many invited people join but supporters don't come back to pay, that is the reason to look at it again.

**How we'd know it works.** Invites made, opened, turned into pages, and tips paid after.

## 3. Tips from abroad

**Today.** Our checkout asks the partner only for Nigerian cards and naira transfers. A foreign card probably can't pay. This has not been tested.

### What it costs

From the partner's public fee pages, read 28 December 2026: an international card costs 5% + $0.40, and 1.5% more when the card was issued outside the US. The partner's pricing page doesn't mention the 1.5%, so it has to be confirmed.

| Tip  | Card cost, with the 1.5% | TipMe's 5% fee | Short by |
| ---- | ------------------------ | -------------- | -------- |
| $5   | $0.73                    | $0.25          | $0.48    |
| $10  | $1.05                    | $0.50          | $0.55    |
| $25  | $2.03                    | $1.25          | $0.78    |
| $100 | $6.90                    | $5.00          | $1.90    |

So our fee never covers it, at any size. A dispute costs $15 more, and a refund doesn't give the card cost back.

### What I'd build

- **International cards only**, priced in US dollars. The partner charges cards in pounds, euros and other currencies too, so those can follow. Crypto comes last, after a lawyer has looked at it.
- **The supporter pays the extra**, as its own line before paying: "International card fee". The creator is charged the same TipMe fee as on any tip.
- **Creators always receive naira**, at the rate shown when the supporter pays. Nobody manages a dollar balance.
- **A $5 minimum**, because the $0.40 makes smaller tips poor value.
- The dashboard's "From abroad" pieces that were left out: Home, the Tips filter, and Earnings.

### The hard part

The partner's documents say a payment priced in dollars lands in our balance as dollars. They say it lands as naira only when the price has a naira option. Creators are paid in naira, so somebody has to exchange it, and the rate can move in between. We shouldn't build until we know who does that, at what rate, and when the rate is fixed.

### To find out first

**In the sandbox:**

1. Does a foreign card work on a naira price, and does the money arrive as naira?
2. Do our page's own card boxes take foreign cards?
3. Does the payment tell us the rate and the exact cost, so our books can record both?

**From the partner, in writing:**

1. Is the 1.5% charged on top of 5% + $0.40?
2. Can we show a supporter a rate and have it kept until they pay?
3. Who exchanges dollars into naira for a platform that collects for others, and what does that cost?
4. On a refund or a dispute months later, which rate is used, and who bears the difference?
5. Are tips to people in Nigeria from cards abroad allowed on our account?

**From a lawyer:** whether receiving money from abroad for other people changes what TipMe has to register for or report.

### Steps, once those are answered

1. Draw the screens: the amount in dollars, the fee line, "about ₦… to Ada", the receipt, and a creator's view of the tip.
2. Record both currencies and the rate with every tip. The books stay balanced in each currency.
3. Fees, limits and refunds for these tips, set in Ops.
4. Behind its own switch, off. Staging, then a few named creators, then everyone.

## Decisions for the owner

1. **Order:** gifts, invites, then abroad?
2. **Invites:** links the supporter sends themselves, with no money held?
3. **Abroad, the extra card cost:** paid by the supporter as its own line? The other choices are a higher TipMe fee on these tips, or TipMe losing money on each one.
4. **Abroad, creators:** always naira?

## Sources

- Partner fees and currencies: https://docs.bachs.io/for-you/fees, https://docs.bachs.io/for-you/supported-currencies, https://docs.bachs.io/guides/payments/payment-method-support, https://docs.bachs.io/guides/checkout/any-currency-checkout, https://docs.bachs.io/guides/refunds, https://bachs.io/pricing
- Our own payment page: `docs/superpowers/specs/2026-12-22-own-checkout-design.md`
- Giving's money rules: `docs/superpowers/specs/2026-12-09-giving-phase2-money-design.md`
- What our checkout asks for: `packages/payments/src/bachs/provider.ts`
