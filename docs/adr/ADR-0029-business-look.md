# ADR-0029 — A business's own look on the page customers open

Date: 2027-01-01
Status: PROPOSED. The owner approved the drawings (review board, batch 49) and asked for them to be built on 1 January 2027. Behind the `business_pro_extras` switch, which is off. Merging and turning it on each need the owner's yes.
Owners: Product (owner), Engineering

This is a product decision, not a legal approval. D-02, D-04, D-06, D-07 and D-11 stay OPEN.

## Context

A printed code opens `/b/<business>/<place>`, which looks the same for every business. Business Pro lets an owner make it look like their place. Customers trust this page to pay on, so what an owner can change is small.

## Options considered

- **A page builder, like Page Studio.** Far more to keep readable and honest, for a page people look at for a few seconds.
- **Any colour.** Many would make the white initials unreadable.
- **A cover, one of six colours, a welcome, and each place's photo and hours.** Chosen.

## Decision

1. **For the business:** a cover, one of six colours that white words are readable on, and a welcome of up to 120 characters. **For each place:** a photo, which replaces the cover on that place's page, and opening hours.
2. **Only owners change it.** A manager of one place doesn't see the part.
3. **The welcome can't hold a link, an email or a phone or account number.** The business's checked name, the "Verified business" line and who is tipped stay where they were.
4. **Every cover and photo is kept at 1440×600**, with a small copy at 192×156. The page shows that whole shape, so what the owner frames is what customers see.
5. **With no cover, the top is a band of the colour.** A business that has saved nothing keeps today's page.
6. **When Business Pro ends, customers get the plain page and everything is kept.** It comes back when the business renews. Until then the owner can take a picture away but can't change anything else.
7. **Hours are Lagos time and information only.** A closed place still takes tips. Closing at or before opening means the next day.
8. **Customers see it only on the redesigned page** (`public_redesign`). The page for tipping one person is unchanged.

## Consequences

- **A business can upload another brand's picture**, as with a logo. Staff can pause the business; there is no separate review (threat B7).
- **Pictures are public** while the business is verified, not paused and on Business Pro, and the switch is on. Any other time their addresses answer 404.
- **Each change has the business's public pages read again**, so customers see it on their next visit. When the plan ends the pages follow within their usual cache time.
- Without R2 the pictures sit in Postgres, like logos and photos. The small copies always do.
