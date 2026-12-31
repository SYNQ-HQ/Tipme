# Runbook: a recipient can't sign in

**When:** a recipient says the code never arrives, the code is refused, they are locked out, or they can't get into their email any more.

People sign in with a code sent to their email address. Phone numbers are not used for signing in: the API refuses them wherever real email is on.

## What the system does

- **Codes** are 6 digits and valid for 10 minutes. Only the newest code for an address works, and each code works once.
- **Limits:**
  - per client (address) per hour:
    - `RATE_LIMIT_SIGN_IN_CODES_PER_HOUR` sign-in code requests (default 60, at most 1,000; many people share one
      carrier address), and ten times that for an IPv6 /48 across its /64s (only requests its /64 allowed count
      toward the /48). Lowering it is the emergency lever; if carrier users in one /48 report being refused codes,
      the ratio (`SIGN_IN_CODE_WIDE_RATIO` in the rate-limit guard) is the lever to raise;
    - `RATE_LIMIT_AUTH_PER_HOUR` (default 10) for the `auth_code` bucket: every other code request (account
      recovery, payout destination, email change and the withdrawal PIN);
    - three times `RATE_LIMIT_AUTH_PER_HOUR` verifications (30);
  - 3 codes per inbox per hour: `john+1@gmail.com`, `j.ohn@gmail.com` and `john@ｇｍａｉｌ.com` (full-width) are
    one inbox, as are a Unicode domain and its punycode spelling, and the code goes to the address as typed; 5 wrong codes lock that address for 15 minutes, for that purpose only (a mistake
    on the bank screen doesn't lock sign-in), and a wrong code is forgotten after an hour;
  - past `RATE_LIMIT_SIGN_IN_CODE_SPIKE_PER_HOUR` (default 1,000) sign-in codes in an hour, across TipMe, to addresses with no
    account, one `sign_in_code_spike` issue opens for staff. It blocks nothing, and names the switch that does:
    “Bot check on sign-in codes” (`settings-and-switches.md`).
- **The answer never reveals whether an address has an account.** It says "sent", or, for any address alike, that it is locked or has had too many codes, and how long to wait.
- **Delivery** is by the provider shown as active in Ops → Providers. On your own computer and on staging copies with pretend mail, codes appear in the development inbox (`/dev/inbox`) instead; production refuses that inbox.

- **A code approves one thing** (28 Dec 2026). A bank code's email names the bank and the last four digits, and saves only
  that account; a Giving withdrawal's names the amount. Changing either needs a new code. Closing an account needs a code
  sent to its own confirmed email (an account with none closes without one); if closing is refused because of money or a
  business, the same code still works until it expires.

## Steps

1. **"The code never came":**
   - Check the spelling of the address with them, and their spam folder.
   - Ops → Email shows whether the message was sent, delivered or bounced. A bounced address is not emailed again.
   - If the address asked for 3 codes in the last hour, it must wait. The screen says how long.
   - "We couldn’t run a quick security check": the bot check is on and their browser couldn't load it. They refresh,
     or allow `challenges.cloudflare.com` in their ad or script blocker.
   - Other words about "the security check" name their own cause: a wrong date and time on the device, a connection
     too slow for 45 seconds, a browser that can't run it, or Cloudflare saying no (another browser or network). "Our
     security check isn’t working" means our site key or its hostname is wrong: turn the switch off.
2. **"The code is refused":**
   - Note: anyone who knows an address can lock it this way (known limitation; it clears after 15 minutes).
   - Only the newest code works, for 10 minutes.
   - After 5 wrong tries the address is locked for 15 minutes. That clears by itself; there is no manual unlock.
3. **"I can't get into my email any more":** if they added a **recovery email** in Settings, they use **Can't get into your email?** on the sign-in page (`/recover`).
   - A code goes to the recovery email, then another to the new address. The move happens **24 hours later**.
   - The old address and the recovery email are told. Any signed-in device can cancel it in Settings.
   - After 24 hours the new address signs in, and every other session has ended. Moving the address also starts the 72-hour wait for bank changes.
   - The account's **live** API keys and webhooks are switched off then too, live connected apps are disconnected, and an app they built loses its secret and its live webhook. The new address is told what stopped. A website, shop or app that used one stops working with TipMe until its owner puts a new key or secret in, which they can make after the same 72 hours. A webhook can be turned on again, and an app connected again, at once. Test ones stay on, except that an app's one secret serves both.
   - It does not change who is on a business's or an organisation's team. Ask them to check the team.
   - Without a recovery email there is no self-service way back. Don't move an address by hand without identity checks (D-06).
4. **"Someone else can read my email":** they sign in on any device, open **Settings → Sign-in and security**, press **Sign out of all other devices**, then change their email. If a withdrawal may be at risk, freeze the page's withdrawals (Ops → Pages) while it is looked at.

## Never

- Read, log or share codes, session tokens or full email addresses. Logs never contain them.
- Change `users.email` directly in the database. It bypasses the code check and the session revocation.
