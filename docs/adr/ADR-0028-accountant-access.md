# ADR-0028 — An accountant can open a business's reports

Date: 2027-01-01
Status: PROPOSED. The owner approved the drawings (review board, batch 49) and asked for them to be built on 1 January 2027. Behind the `business_pro_extras` switch, which is off. Merging and turning it on each need the owner's yes.
Owners: Product (owner), Engineering

This is a product decision, not a legal approval. D-02, D-04, D-06, D-07 and D-11 stay OPEN.

## Context

A business on Business Pro gets a report each month (ADR-0027). The person who needs it is often an accountant, who works outside the business and has no TipMe account. Forwarding files by hand works, but it is a chore each month. Making the accountant a manager would show them staff, notes and live tips.

## Options considered

- **An account with an accountant's role.** One more role to check at every business route, and a sign-up for someone who wants one file a month.
- **A link that opens the reports by itself.** Simple. Anyone the email is forwarded to could read them, for ever.
- **The file attached to the email.** The same problem, and a copy of the business's numbers in every inbox it passes through.
- **A link, and a code sent to the accountant's own email.** Chosen.

## Decision

1. **One accountant for each business**, named by email. Only an owner can add, change or remove them, and only on Business Pro. Removing works on any plan.
2. **The link alone shows the business's name and part of the accountant's email** (`a•••@…`), and can send a code to that email. It never takes an email from the person who opened it.
3. **The code opens the finished months as PDFs, in that browser, for 12 hours.** The browser holds a random secret in a cookie that no page can read; TipMe keeps only its hash. The codes are the sign-in codes: 10 minutes, a few tries, the same limits and lockouts.
4. **They get the same report an owner gets, for the whole business.** No staff pages, notes, live tips, banks or settings. The list shows how many tips each month had.
5. **A link that was never one, was removed or replaced, or whose business left Business Pro or was paused, gives the same answer (404).** The page says it has stopped working. Replacing the accountant makes a new link, so the old one stops in the same moment.
6. **The email on the 1st** has the business's name, the month and the link, and no numbers. The accountant can stop it from the email itself; the reports still open, and the owner sees that it was stopped. Adding the same email again doesn't start it again.

## Consequences

- **The link's id is in its address**, so it can be in a log. It opens nothing without the code.
- **The 12 hours belong to the email, not to one link.** An accountant who looks after two businesses proves their email once for both.
- **Files an accountant has saved stay with them** after they are removed.
- **Adding someone sends them nothing that day.** The first email comes with the next finished month.
- The accountant's email is another person's detail, given by the owner: see the privacy register. The Privacy page must cover it before the switch goes on.
