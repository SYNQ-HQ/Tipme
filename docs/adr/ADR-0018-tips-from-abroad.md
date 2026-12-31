# ADR-0018 — Tips from abroad, paid in dollars and owed in naira

Date: 2026-12-28
Status: PROPOSED. The owner approved the screens and asked for the build on 28 December 2026. The switch `dollar_tips` is off everywhere.
Owners: Product (owner), Engineering

This is a product and engineering decision. It is not a legal, regulatory or payment-partner approval, and no D-item changes: D-02, D-04, D-06 and D-07 stay OPEN.

## Context

TipMe's checkout takes Nigerian cards and naira transfers only. The partner charges cards from abroad in dollars, and a dollar payment lands in TipMe's dollar balance two to four days later. Creators are owed naira. The partner converts a balance through its API: a quote, then the conversion at that quote.

## Decision

1. The tip stays a naira tip. The dollar charge is one row beside its quote. No naira column, sum or limit ever holds cents.
2. The app reads the rate from the payment partner as a tip is quoted (at most 5 minutes old) and keeps every reading. If it can't be read, or it jumped more than 10%, dollar tips are closed: it never guesses. The card cost, the smallest tip and an optional cushion are settings staff store with a second person.
3. The naira value is fixed when quoted. TipMe carries the risk that the rate moves before the exchange.
4. The books post each currency in its own transaction. The creator's share waits in `awaiting_exchange` and is released only when the dollars it came from have become naira, so nobody is paid with another person's money.
5. The supporter pays the card cost, quoted at the highest rate because the card's country isn't known beforehand.
6. Only tips TipMe collects, only on TipMe's own page, card only.
7. (31 December 2026.) The worker exchanges the dollars at the partner once an hour, whole tips only. What it asks for is written down first, one exchange is open at a time, and an outcome that isn't known is looked up, never asked for again.

## Alternatives

- **Staff typing in a rate.** First proposed; the owner refused it on 28 December 2026. It would always be out of date.
- **A public exchange rate service.** Not the rate the partner exchanges at, so the gap would be TipMe's loss.
- **A naira price for a card from abroad.** Not documented as working, and the sandbox can't show it.
- **A dollar price with a fixed naira option.** It lands as naira only when the supporter chooses to pay in naira, which a person with a dollar card would not.
- **`tips.currency = 'USD'`.** Balances, limits, earnings and referrals sum minor units without looking at the currency, so cents would be added to kobo.
- **Exchanging each tip as it is paid.** Its dollars take days to become available, and a request for one tip is no safer than a request for many.
- **Staff exchanging in the partner's dashboard.** People's tips would wait for someone to remember.
- **Paying creators at once from TipMe's naira.** It would lend recipients' money, or need a float nobody has agreed to.

## Financial, security, privacy and accessibility impacts

New accounts `currency_exchange`, `awaiting_exchange` and `exchange_difference`, illustrative pending finance sign-off (ADR-0006). TipMe can gain or lose on the rate. Disputes on cards from abroad cost $15 each. No new personal data is stored: the card's country is neither read nor kept.

## Rollout and rollback

Off everywhere. Staging with sandbox money first. Turning it off closes new dollar tips; those already started finish. What must be true before production is in the design.

## Validation evidence

`docs/superpowers/specs/2026-12-28-tips-from-abroad-design.md`; the owner's sandbox check, `docs/runbooks/abroad-sandbox-check.md` (not run yet).

## Linked PRD requirements

PRD 6.4 balances owed are a payable; PRD 6.5 provider abstraction; AGENTS.md money invariants.
