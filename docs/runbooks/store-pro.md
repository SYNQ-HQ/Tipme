# Selling Pro in the phone app

Decision and rules: ADR-0019. The switch is `pro_store_sales`, off everywhere. The app offers Pro only when the switch is on **and** this server has that store's key.

## Before anything else (the owner)

1. An Apple Developer Program account and a Google Play Console account, both for SYNQ REPUBLIC LIMITED.
2. In each, accept the paid apps agreement and give the bank and tax details. Until then a store sells nothing, even to testers.
3. Apply for **Apple's Small Business Program**. The lower share starts only after Apple accepts, and never for sales made before that. Check Google's current share for subscriptions in the Play Console.

## The subscription in each store

|            | App Store Connect                     | Play Console                                       |
| ---------- | ------------------------------------- | -------------------------------------------------- |
| App        | `xyz.usetipme.app`                    | `xyz.usetipme.app`                                 |
| Product    | `xyz.usetipme.app.pro.month`, 1 month | `pro_month`, one monthly base plan that renews     |
| Free trial | none                                  | no offers: the app sells the first one it is given |
| Sharing    | Family Sharing off                    |                                                    |
| Grace      | Billing Grace Period on               | Grace period on                                    |
| Pausing    |                                       | off: a paused month would read as a failed payment |

- A product id can never be used again once deleted.
- Set the price in both stores, and again whenever Ops changes it. The app shows the store's.
- Apple wants the price, the length, and links to the Terms and the Privacy page beside the button. They are there.

## Keys

All five go in the server's env file, for the API and the worker. Paste each file as base64, on one line.

| Variable                      | From                                                                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `APPLE_STORE_ISSUER_ID`       | App Store Connect, Users and Access, Integrations, In-App Purchase                                                                               |
| `APPLE_STORE_KEY_ID`          | The same page, once a key is made                                                                                                                |
| `APPLE_STORE_PRIVATE_KEY`     | The key's `.p8` file, which can be downloaded once                                                                                               |
| `GOOGLE_PLAY_SERVICE_ACCOUNT` | A Google Cloud service account's JSON key, with the Android Publisher API on, invited in the Play Console to see orders and manage subscriptions |
| `STORE_TEST_HANDLES`          | Usernames the stores' reviewers sign in with (production only)                                                                                   |

The first three go together: with one missing, the API and the worker refuse to start and name it. A wrong key does the same.

## Trying it on staging

1. Put the keys on staging and turn on `pro_store_sales` there. Every test purchase counts on staging.
   - Until Apple has released the app once, its real store refuses our key. The server then asks Apple's test store, but only where test purchases count (staging, and `STORE_TEST_HANDLES` in production).
2. Install a build whose server is staging: TestFlight, or Google's internal testing with the tester's address added under license testing.
3. Check each on both phones, and write down what happened:
   - buy; Pro is on, and `store_payments` has one row
   - close the app the moment the store says "done", open it again; Pro is on
   - let it renew (minutes, for test accounts); the paid date moves
   - cancel in the store; Pro stays to the paid date, then ends
   - refund it from the store's console; Pro ends within six hours
   - sign in to a second TipMe page on the same phone and restore; refused, in words
   - take the app off, put it back; Pro is found by itself
   - Google only: let it end, tap "Resubscribe" in the Play Store itself, then open the app; Pro is on. Google gives the money back if the app isn't opened within three days
   - "Ask to Buy" (Apple) or a slow test card (Google); it waits, then turns on

## Turning it on in production

Needs the owner's yes and a second person. Do the staging list first, and read the app's wording against each store's current rules. Then keys, then the switch.

## When something is wrong

- **Someone paid and isn't on Pro.** Have them open the app; it asks again by itself. If not, Pro page, "Restore a purchase". "Already pays for another TipMe page" means it was bought for a different username.
- **"We couldn't find this payment."** The store told us five times it doesn't know the purchase. Check that the keys and the product ids are for the same app, and ask for the store's receipt.
- **Someone wants to cancel, or their money back.** Only the store can. iPhone: Settings, their name, Subscriptions. Android: Play Store, Payments and subscriptions. TipMe can't refund a store's payment.
- **`store.unavailable` in the logs.** The store didn't answer, or refused our key. Pro stays on for up to three days past the paid date while it lasts.
- **Stop selling.** Turn off `pro_store_sales`. Everyone who bought keeps it, and it goes on renewing.
