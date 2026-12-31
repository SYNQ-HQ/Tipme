# Tips from abroad: the sandbox check

For the owner, on your own computer. Test money only. It answers: can a tip be charged in dollars on our own page, what does the card cost, where does the money land, what is the rate to naira, and can the dollars be exchanged?

The script accepts only an `sk_sandbox_` key, talks only to the partner's sandbox, and refuses to start in a live setup. It never prints the key, a payment secret or a customer's details.

## Run it

```bash
cd /Users/dev/Workspace/SynqHQ/Tipme/.claude/worktrees/tips-from-abroad && node --env-file=/Users/dev/Workspace/SynqHQ/Tipme/.env scripts/abroad-sandbox.mjs
```

Then open http://127.0.0.1:4791.

## Do these

|     | Do                                                                        | Good result                                         |
| --- | ------------------------------------------------------------------------- | --------------------------------------------------- |
| 1   | **Start: dollars**                                                        | A1 passes, and one card box shows on the page       |
| 2   | Card `4242 4242 4242 4242`, any future date, any code, **Pay**            | "succeeded"                                         |
| 3   | **Check result**. If A3 says "none yet", wait a minute and press it again | A2 and A3 pass. A4 and A5 show where the money is   |
| 4   | **Ask for the rate**                                                      | A7 passes with a rate and the time it is good until |
| 5   | **Exchange $10** (test dollars from TipMe's sandbox balance)              | A9 and A10 pass: exchanged, and found again         |
| 6   | **Refund it**                                                             | A8 passes, in dollars                               |
| 7   | **Start: dollars, naira beside it**, pay, **Check result**                | Whether A4 and A5 say naira this time               |
| 8   | **Start: dollars**, card `4000 0000 0000 0002`, **Pay**                   | A clear message, and you can try again              |

If A9 says the partner refused, send its words back: TipMe's account may need conversions turned on by the partner, or the test dollars may not be available yet.

Nothing should say "BLOCKED by our policy".

The sandbox has no card marked as foreign, so this can't show the extra 1.5% or a card a bank abroad refuses.

## Send back

The terminal text and the "What happened" box from the page. Both are safe to paste.
