# Own checkout: the sandbox check

For the owner, on your own computer. Test money only. It answered one question before anything was built: can people pay on a TipMe page with the payment partner's embedded fields? The page is built now (`/pay/<tip>`, behind the `own_checkout` switch: [settings and switches](settings-and-switches.md)). Run this again when the partner changes its fields. Design: `docs/superpowers/specs/2026-12-22-own-checkout-design.md`.

The script accepts only an `sk_sandbox_` key, talks only to the partner's sandbox, and refuses to start in a live setup. It never prints the key or a payment secret.

## Run it

`.env` in the main folder needs `BACHS_SANDBOX_API_KEY`.

```bash
cd /Users/dev/Workspace/SynqHQ/Tipme && node --env-file=.env scripts/own-checkout-sandbox.mjs
```

To check a creator's own account as well, add `--account=` and the id of a sandbox account that can take payments (it starts with `acct_`).

Then open http://127.0.0.1:4790.

## Do these

|     | Do                                                                            | Good result                                          |
| --- | ----------------------------------------------------------------------------- | ---------------------------------------------------- |
| 1   | **Start: TipMe collects**                                                     | The terminal shows PASS for E1 and E2                |
| 2   | Type a test email, **Card**, one of the partner's sandbox test cards, **Pay** | A code box appears if asked; then "succeeded"        |
| 3   | **Check result**                                                              | PASS for E4                                          |
| 4   | Start again, **Bank transfer**, **Pay**                                       | Bank, account number and time appear in our own page |
| 5   | Reload the page now                                                           | The same account number comes back                   |
| 6   | **Cancel this attempt**, then **Card**                                        | You can switch to card                               |
| 7   | Start again with a test card that fails                                       | A clear message, and you can try again               |
| 8   | **Start: creator collects**, then steps 2 and 3                               | The same results. This is the big unknown            |

Nothing should say "BLOCKED by our policy".

Test cards are on the partner's sandbox checkout page, under **Test cards**. That panel also completes test bank transfers; whether there is a way to do it from our own page is one of the things to find out.

## Send back

The terminal text and the "What happened" box from the page. Both are safe to paste.
