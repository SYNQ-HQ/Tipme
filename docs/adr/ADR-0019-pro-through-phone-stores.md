# ADR-0019 — Pro sold in the phone app by Apple and Google

Date: 2026-12-28
Status: PROPOSED. The owner decided on 28 December 2026 that the app sells Pro through each phone's own store, that the website goes on selling it, that people are pointed to the website first where the stores allow it, and that TipMe will apply for Apple's lower rate for small businesses. Built and off (`pro_store_sales`). Never tried against a real store: that needs the developer accounts.
Owners: Product (owner), Engineering

This is a product decision. It is not a legal, tax, store or payment-partner approval, and no D-item changes: D-02, D-04, D-06 and D-07 stay OPEN.

## Context

Apple and Google ask that a digital subscription sold inside an app is paid through their own store, which keeps a share. An app may not send people to another way to pay, apart from links Apple allows on its US store. ADR-0018 left the choice to the owner.

## Options considered

- **Sell on the website only, and show the plan in the app.** No share to anyone, but nobody can get Pro where they are most likely to want it.
- **A link in the app to the website's payment page.** Allowed on Apple's US store only, under a court order that is still being appealed. TipMe's people are mostly in Nigeria.
- **A service between us and the stores (RevenueCat and others).** Less to build. It adds a company that learns who pays, a fee, and a second place that says who is on Pro.
- **Our own server asks the stores.** Chosen.

## Decision

1. **The store sells it.** One monthly subscription in each store: `xyz.usetipme.app.pro.month` and `pro_month`. The app shows the store's own price, in the person's own currency, and never one of ours.
2. **The phone is never believed.** It sends only which purchase to ask about: Apple's transaction id or Google's purchase token. Our server asks the store, checks the product, the app and the page it was bought for, and only then turns Pro on.
3. **A purchase belongs to one page.** The app gives the store the page's id with the purchase. A subscription bought for one page is refused for another.
4. **The app keeps asking until it is settled.** It tells the store "delivered" only after our server accepts. If our server or the store can't answer, the app says so, offers nothing to buy, and asks again every half minute and each time it is opened. It stops when the store holds nothing for the person, or when the store has said five times that it doesn't know the purchase; then the app gives our support address.
5. **We read; we aren't called.** The worker reads each subscription at its paid date and at least every six hours, so a cancelled, refunded or failed one is noticed. No address of ours is open to the stores.
6. **If a store can't be read, Pro stays on for up to three days** past its paid date.
7. **One plan at a time.** While a store pays for Pro, the website refuses a second payment. The app sells only to a page on Free, or in the days after a month from the website has ended, and not while a card payment they started can still be finished.
8. **The app sells only this.** Business Pro and Giving Pro are described in the app and not sold there, and nothing in the app says where else to buy. The website's payment page and paying from the balance do nothing in the app.
9. **Where to recommend the website:** emails, social posts and the website itself. Never inside the app.

## Rationale

The server already owned every plan change, so a store is one more thing it can ask, like a payment. Reading on a schedule needs nothing new open to the internet and can't be missed or forged. The cost is that a refund shows up to six hours late.

## Financial, security, privacy and accessibility impacts

- **Money.** The store is the seller to the person; it takes its share, refunds, and pays SYNQ REPUBLIC LIMITED monthly. **Nothing is posted to the ledger.** `store_payments` keeps what each store said was charged, for matching against the stores' own reports. How this income is booked and taxed is for the accountant.
- **Price.** Set in each store, not in Ops. A change in Ops doesn't change it, so the two must be changed together.
- **Security.** Two secrets, on the API and the worker only. A test purchase never counts in production, except for the usernames in `STORE_TEST_HANDLES` that the stores' reviewers use. 10 tries a minute for each person.
- **Privacy.** The store gets the page's id, a random number that says nothing by itself. We keep the store's reference, dates and price. No name, card or store account reaches us.
- **Accessibility.** The buying sheet is the phone's own. Each state is in words and is read out.

## Rollout and rollback

Steps and accounts: `docs/runbooks/store-pro.md`. Off, nothing new is sold, and Pro already bought goes on and is still read. Turning it off never cancels anyone: only they can, in the store. Migration `0195` adds two tables and changes no existing data.

## Consequences

- Someone who pays through a store costs TipMe that store's share of the month.
- Closing an account can't stop a store's charge. The closing sheet says so first.
- Auto-renew here is the store's, separate from `pro_auto_renew`.
- The app needs one more native package, `expo-iap`.

## Validation evidence

- `packages/domain/test/store-pro.test.mjs`, `packages/payments/test/stores.test.mjs` (answers made up from each store's published format), `packages/database/test/integration/store-pro.test.mjs`, `tests/integration/store-pro-api.test.mjs`, `apps/worker/test/pro-handlers.test.mjs`, `apps/web/test/pro-store.test.mjs`, `apps/mobile/test/store.ios.test.tsx` and `store.android.test.ts`.
- **Not done:** a purchase, renewal, cancellation or refund with a real store's test account, on either phone.

## Linked PRD requirements

TipMe Pro (ADR-0015); the phone app (ADR-0018).
