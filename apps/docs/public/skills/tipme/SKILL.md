---
name: tipme
description: Take tips with TipMe (usetipme.xyz) from a website, app or server. Use when adding a TipMe tip button or tip link, making a TipMe checkout, handling TipMe webhooks, reading tips, balance or withdrawals from the TipMe API, or reviewing code that does any of these.
---

# TipMe

TipMe takes tips in naira. The API is at `https://open.usetipme.xyz`. Supporters always pay on a page TipMe opens, never inside the site you are building.

## Before you write code

1. Read the page for the job. Each docs page is also plain Markdown:
   - Tip button and widget: https://docs.usetipme.xyz/guides/button-and-widget.md
   - Tip links and QR codes: https://docs.usetipme.xyz/guides/tip-links-and-qr.md
   - Checkouts: https://docs.usetipme.xyz/guides/checkouts.md
   - Idempotency: https://docs.usetipme.xyz/guides/idempotency.md
   - Webhooks: https://docs.usetipme.xyz/guides/webhooks.md
   - Reading tips and balance: https://docs.usetipme.xyz/guides/reading-tips.md
   - Keys and scopes: https://docs.usetipme.xyz/guides/api-keys.md
   - Errors: https://docs.usetipme.xyz/errors.md
   - Every page: https://docs.usetipme.xyz/llms.txt
   - Every route and field: https://docs.usetipme.xyz/openapi.json
2. Look at the project. Use its language, framework, database and test tools. The guides have samples in many languages.
3. Don't invent an address, field, status, event or library. TipMe has no official package to install: call the API over HTTPS. If the docs don't say it, tell the person instead of guessing.

## Pick the simplest way

- **Only a way to tip on a site:** the button. It needs no key and no server code.
- **A set amount, or an order to match a payment to:** a checkout, `POST /v1/checkouts`.
- **Something must happen after payment:** a checkout and a webhook.
- **Showing tips or keeping books:** `GET /v1/tips`, `GET /v1/balance`, `GET /v1/payouts`. No route can move money out.

## Keys

- Read the secret key from the environment variable `TIPME_SECRET_KEY`, on the server only. Never put it in a web page, a phone app, a log, a test file or a commit, and never ask the person to paste it into the chat.
- Build with a test key. It starts with `tm_test_sk_` and moves no money. Live secret keys start with `tm_live_sk_`: leave the switch to live to the person.
- Ask for only the scopes the code uses. `checkouts:write` makes a checkout and reads it back; `tips:read` reads tips.

## Money

- Amounts are in kobo, as a string of digits: `"500000"` is ₦5,000. Never use decimals or floating point.
- Take the amount from the order on the server, never from the browser. When the supporter picks the amount, check it on the server and save it on the order.
- Read the page's smallest amount from `minimum_amount` in `GET /v1/pages/{handle}`, and TipMe's fee from each tip. Never write either into the code.

## Checkouts

1. Make an `Idempotency-Key` for the attempt and save it on the order before the request. A retry sends the same key and the same body.
2. Call `POST /v1/checkouts`, save the checkout's `id` on the order, then send the supporter to its `url`. Don't put it in a frame. It expires after 60 minutes.
3. The return address is not proof of payment: anyone can open it. Find the order from your own session, read `GET /v1/checkouts/{id}` with the id saved on the order, and treat it as paid only when the `id` matches, `status` is `paid`, and `amount` and `currency` are what the order costs.
4. `paying` means the payment is still under way. Say it is being checked. It is not paid and not failed.
5. Before a second checkout for the same order, read the first. `paid`: stop. `paying`: wait. `pending`: send the supporter to its `url` again. `failed` or `expired`: make a new one with a new key.

A `return_url` must match one listed on the key, character for character.

## Webhooks

1. Read the raw body as it arrived, before any JSON parsing.
2. Check the `TipMe-Signature` header, `t=…,v1=…`. `v1` is the hex HMAC-SHA256 of `<t>.<raw body>` with the endpoint's signing secret, kept in `TIPME_WEBHOOK_SECRET`. Compare in constant time. Refuse it when `t` is more than five minutes from now. A header can carry two `v1` values while a secret is being replaced: accept either.
3. Answer `ping` with `200` and stop. Its `data.object` is `null`.
4. Skip an event id you have already handled. The same event can arrive twice, and events can arrive out of order.
5. Of the events, fulfil an order on `checkout.paid` only, once per checkout id, after the same checks as step 3 of Checkouts. The same payment also sends `tip.paid`, with a different event id. The return page and the webhook may both find an order paid: use one function for both, which marks it once.
6. Save the event id and the order's change in one database transaction, with a unique index on the event id, so a crash or two deliveries at once can't lose a payment or count it twice.
7. Answer within 10 seconds and do slow work afterwards. `400`: a wrong signature or an old timestamp. `200`: handled, a repeat, an event you don't use, or a checkout with no order or that doesn't match its order (log it). `500`: the checkout can't be read, doesn't read as paid yet, or saving failed, so TipMe sends it again.

TipMe can't reach `localhost`. In tests, sign your own deliveries; to get real ones, use a tunnel with a public `https` address.

## Errors

- Handle an error by its `error.code`. Log its `request_id`, never the key.
- On `429`, `500`, `503` or a timeout, wait and retry with the same `Idempotency-Key`. Use `Retry-After` when it is sent. Don't retry `400`, `401`, `403`, `404` or `409` unchanged.

## Before you say it is done

- Test mode can't make `paying` or `expired` on demand, so use a pretend TipMe in the tests for those. Pay and fail a real test checkout too.
- Test these: a paid, a failed and an expired checkout; a return with nothing paid; an amount that doesn't match; the same event twice; a wrong signature; an old signature.
- Tell the person what you ran, what you didn't, and what they must do in their TipMe dashboard: make the key, list the return address on it, add the webhook endpoint.
- Point them to https://docs.usetipme.xyz/guides/going-live.md before they switch to a live key.
