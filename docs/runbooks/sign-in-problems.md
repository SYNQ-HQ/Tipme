# Runbook: a recipient can't sign in

**When:** a recipient says the code never arrives, the code is refused, they are locked out, or they changed or lost their phone number.

## What the system does

- **Codes** are 6 digits and valid for 10 minutes. Only the newest code for a number works, and each code works once.
- **Limits:**
  - 3 codes per number per hour;
  - per client (address) per hour:
    - `RATE_LIMIT_SIGN_IN_CODES_PER_HOUR` sign-in code requests (default 60, at most 1,000; many people share one
      carrier address), and ten times that for an IPv6 /48 across its /64s (only requests its /64 allowed count
      toward the /48). Lowering it is the emergency lever; if carrier users in one /48 report being refused codes,
      the ratio (`SIGN_IN_CODE_WIDE_RATIO` in the rate-limit guard) is the lever to raise;
    - `RATE_LIMIT_AUTH_PER_HOUR` (default 10) for the `auth_code` bucket: every other code request (recovery and
      `auth/recover`, payout destination, email change and phone change codes);
    - three times `RATE_LIMIT_AUTH_PER_HOUR` verifications (30);
  - 3 codes per inbox per hour: `john+1@gmail.com`, `j.ohn@gmail.com` and `john@ｇｍａｉｌ.com` (full-width) are
    one inbox, as are a Unicode domain and its punycode spelling, and the code goes to the address as typed (the answer still says "sent"); 5 wrong codes lock the email for 15 minutes;
  - past `RATE_LIMIT_SIGN_IN_CODE_SPIKE_PER_HOUR` (default 1,000) sign-in codes in an hour, across TipMe, to addresses with no
    account, one `sign_in_code_spike` issue opens for staff. It blocks nothing, and names the switch that does:
    “Bot check on sign-in codes” (`settings-and-switches.md`);
  - 5 wrong codes lock the number for 15 minutes.
- **The code request always answers "sent".** It never reveals whether the number has an account.
- **Delivery** is pretend until a messaging provider is approved (D-11). Codes and links appear in the development inbox (`/dev/inbox`, API `GET /v1/dev/inbox`), which exists only with `MESSAGING_PROVIDER=mock` and is refused in production.

## Steps

1. **"The code never came":**
   - Check the number format. Local numbers ("0803 123 4567") are read as Nigerian.
   - In development, look in the pretend inbox. Messages show only the last four digits.
   - If the number asked for 3 codes in the last hour, it must wait.
   - "We couldn’t run a quick security check": the bot check is on and their browser couldn't load it. They refresh,
     or allow `challenges.cloudflare.com` in their ad or script blocker.
   - Other words about "the security check" name their own cause: a wrong date and time on the device, a connection
     too slow for 45 seconds, a browser that can't run it, or Cloudflare saying no (another browser or network). "Our
     security check isn’t working" means our site key or its hostname is wrong: turn the switch off.
2. **"The code is refused":**
   - Note: anyone who knows a number can lock it this way (known limitation; it clears after 15 minutes).
   - Only the newest code works, for 10 minutes.
   - After 5 wrong tries the number is locked for 15 minutes. That clears by itself; there is no manual unlock.
3. **"I lost my number":** if the recipient verified an email, they use **Sign in → Lost your number? → Recover your account**.
   - The link (30 minutes) plus a code sent to the new number schedules the move for **24 hours later**.
   - The old number and the email are warned. Any signed-in device can cancel it in Settings.
   - After 24 hours, signing in with the new number completes the move and ends every other session. Before that, the new number answers "waiting to be moved".
   - Without a verified email there is no self-service recovery yet. Do not move a number by hand without identity checks (D-06).
4. **"Someone else has my old number":** the owner can sign in on any device and use **Settings → Devices → Sign out of all other devices**, then change the number (**Settings → Phone and email**).

## Never

- Read, log or share codes, session tokens or full phone numbers. Logs never contain them.
- Change `users.phone_e164` directly in the database. It bypasses the code check and the session revocation.
