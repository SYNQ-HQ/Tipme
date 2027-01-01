# Moving an old balance: the sandbox check

For the owner, on your own computer. Test money only. It answers one question: can what is on someone's older account be moved to TipMe's account, then on to their new one, without losing or repeating a kobo?

Do it before `collect_move_balances` is turned on anywhere real money is.

The script accepts only an `sk_sandbox_` key, talks only to the partner's sandbox, and refuses to start in a live setup. It never prints the key, an email or a bank number.

## Run it

From the repository, with your `.env`:

```bash
node --env-file=.env scripts/old-money-sandbox.mjs
```

It prints a link after a few seconds. Open it, pay with card `4242 4242 4242 4242`, any future date and any code. The rest runs by itself.

## What each line shows

|     | Line                                                         | Why it matters                                             |
| --- | ------------------------------------------------------------ | ---------------------------------------------------------- |
| 1   | Two accounts for one person, and both can send money         | The old one must be able to send, or nothing moves         |
| 2–3 | A ₦1,000 tip leaves ₦950 on the old account                  | The money to move                                          |
| 4   | Asking for ₦951 is refused                                   | TipMe can never take more than is there                    |
| 5   | ₦950 goes to TipMe's account, with no charge                 | The first leg                                              |
| 6   | The same request again moves nothing                         | A repeat after a lost answer can't take it twice           |
| 7   | ₦950 reaches the new account                                 | The second leg                                             |
| 8   | Both transfers can be found in the partner's list            | How TipMe settles a lost answer                            |
| 9   | ₦150 can be withdrawn from the new account                   | The person can get their money out                         |
| 10  | A refund of the old tip is refused once the account is empty | An old tip's refund needs TipMe's money after the move     |
| 11  | Once TipMe adds ₦200, that refund goes through               | The only way round line 10. TipMe has no button for it yet |

**All PASS:** the plan holds. **A LOOK** on 4, 5, 6, 7 or 8 means the switch stays off until it is understood.

Staging uses the same sandbox balance, so a test tip there in the same few seconds can turn a line into LOOK because of TipMe's figure alone. Run it again.

The sandbox can't show paused payouts, disputes, money waiting to settle, or the partner's real reviews. The first real move is where those show, so it should be one small account.

## Send back

All the lines. They are safe to paste.
