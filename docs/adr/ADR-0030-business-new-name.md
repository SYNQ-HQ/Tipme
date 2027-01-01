# ADR-0030 — A verified business's new name

Date: 2027-01-01
Status: PROPOSED. The owner approved the drawings (review board, batch 49) and asked for them to be built on 1 January 2027. Behind the `business_pro_extras` switch, which is off. Merging and turning it on each need the owner's yes.
Owners: Product (owner), Engineering

This is a product decision, not a legal approval. D-02, D-04, D-06, D-07 and D-11 stay OPEN.

## Context

Once TipMe verifies a business, its name and address are locked. Customers read "Verified business" beside the name on the page where they pay, and until now only TipMe could change it, by hand. Businesses do change their names.

## Options considered

- **Owners change it themselves.** The badge would then sit beside a name nobody checked.
- **Support changes it.** That is today: slow, and nothing guides what staff check.
- **The owner asks, staff check it, and customers see it only then.** Chosen.

## Decision

1. **An owner of a verified business on Business Pro asks.** A manager of one place doesn't see it. One name waits at a time, and any owner can take it back.
2. **Customers see the old name until it is approved.** The address never changes, so printed codes keep working.
3. **Approving needs a second person.** It is the serious action `business.rename`, on `businesses.manage`, as verifying is. Nobody who manages the business can ask for or decide it.
4. **Refusing takes one person**, as nothing customers see changes. Staff choose one of three reasons, and the owners read that reason. Staff's own note stays in the audit log.
5. **Three approved names in any 12 months.** A refused or cancelled one doesn't count.
6. **Staff see other businesses already called that**, however it is written.
7. **A name can't hold a link, an email or a phone number.** It is 1 to 80 characters.
8. **The bank rule is the one there already.** A bank account checked against the old name has to be added again before the next withdrawal (`businessBankBlock`, `name_changed`). Nothing about money changed here; the owners are told.
9. **A plan that ends while a name waits doesn't lose it.** Staff can still decide it, and an owner can still cancel it.

## Consequences

- **Staff have a new kind of issue to answer** (`business_rename`). It closes only by approving, refusing or the owner cancelling.
- **The owners are told in the bell and by email.** The name is never in the email's subject or preview line.
- **Reports, codes and receipts read the name when they are opened**, so older ones show the new name too.
- **Old names are kept** in `business_name_changes`, with which owner asked and when.
