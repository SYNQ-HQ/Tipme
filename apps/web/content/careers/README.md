# Careers roles: how to edit them

Each open role on www.usetipme.xyz/careers is one file in this folder. You change a role by editing its file on GitHub. You do not need to touch any code.

- `business-relationship-manager.md` is the Business Relationship Manager (BRM) role.
- The file name is the role's web address: `business-relationship-manager.md` is `/careers/business-relationship-manager`.
- This README is not a role, and never shows on the site.

## Edit a role on GitHub

1. Open this folder on GitHub and click the role's file.
2. Click the pencil icon (Edit this file), top right of the file.
3. Make your changes.
4. Click the **Preview** tab to check how it looks. GitHub's preview is close to the page but not the same: the page supports only the formats listed below, and shows anything else as plain text.
5. Click **Commit changes…**.
6. Choose **Create a new branch for this commit and start a pull request**, give it a short name, and click **Propose changes**, then **Create pull request**.
7. Wait for the checks on the pull request to finish. If one fails, open it: the message names the file and the line to fix (for example `business-relationship-manager.md line 7: interviewsBegin must be a date like 2026-12-07`). Edit the file again on the same branch; the checks run again.
8. When every check is green, merge the pull request.
9. Deploy staging by hand and look at the page there, then release to production as usual.

## The details at the top

The top of the file, between the two `---` lines, holds the facts the page uses. Keep each on its own line as `name: value`.

```
---
title: Business Relationship Manager (BRM)
team: Growth and Partnerships
reportsTo: Head of Growth
employmentType: Contract, renewable every 3 months
location: Uyo, Nigeria / Remote
interviewsBegin: 2026-12-07
closesOn:
filled:
datePosted: 2026-12-01
applyEmail: hr@usetipme.xyz
applySubject: "BRM Application – "
---
```

- Every line is required except `closesOn` and `filled`. No other names are allowed.
- Dates are written year-month-day: `2026-12-07`.
- `applySubject` is the start of the email subject; the candidate adds their name. Keep the quotes when the value ends with a space.
- Do not use square brackets `[ ]` for anything unfinished (like `[salary]`). The checks refuse them so a placeholder never goes live. Square brackets are only for links.

## The role's text

Below the details is the role's text.

- The paragraphs before the first `##` heading are shown under "About TipMe and the role".
- Each `## Heading` starts a new section, in the order you write them. Every section needs some text under it.
- One section must be headed `## How to apply`. The Apply by email button is placed after its numbered steps.
- The last paragraph of the file is the sign-off ("Together, we build bigger."), shown larger.

## Formatting the page supports

Only these. Anything else shows as plain text.

| You write                              | The page shows                                                              |
| -------------------------------------- | --------------------------------------------------------------------------- |
| `**Find and win.**`                    | **Find and win.** (bold)                                                    |
| `*early-stage*`                        | _early-stage_ (italic)                                                      |
| `- An item` on its own line            | a bullet point (`* An item` works too)                                      |
| `1. A step` on its own line            | a numbered step                                                             |
| `## What we offer`                     | a section heading                                                           |
| `### A smaller heading`                | a smaller heading inside a section                                          |
| `[our site](https://www.usetipme.xyz)` | a link: only `https://`, `mailto:` or a page on this site starting with `/` |
| a blank line between lines             | a new paragraph                                                             |
| two spaces at the end of a line        | a line break inside a paragraph                                             |

A table is written with `|` between the columns, a header row, then a row of dashes:

```
| When | What we expect |
| --- | --- |
| First 7 days | Learn the product end to end |
| By day 15 | Run your own outreach |
```

Every row must have as many columns as the header. The first column is shown in bold, as the row's label.

## Common mistakes the checks catch

The checks on your pull request stop these, with the line to fix:

- **A heading without its space**: `##What we offer` → write `## What we offer`. Use two `#` (or three for a smaller heading). One `#` or four are not headings. To begin ordinary text with `#`, write `\#`.
- **A table without its row of dashes**: under the header row there must be a row like `| --- | --- |`, with the same number of cells as the header, and no blank line between the table's rows.
- **A table row with too many or too few cells**: every row needs as many `|` cells as the header.
- **A list inside a list**: an indented `- ` or `1. ` line. Lists inside lists are not supported; start the line at the left edge.
- **Square brackets around unfinished words**, like `[salary]`.
- **A date written another way**: use `2026-12-07`.

## What the page does by itself

You do not write these; the page makes them from the details at the top:

- the title, the team, who the role reports to, the type, the location and the date interviews begin, at the top of the page;
- the **Apply by email** button and the address shown under it (from `applyEmail` and `applySubject`);
- the role's card on the Careers page, and its listing for Google (job search) and the sitemap;
- closing the role (below).

## Add a new role

1. In this folder on GitHub, open an existing role file and copy all of its text.
2. Click **Add file** → **Create new file**.
3. Name it for the web address you want, in lowercase with dashes, ending in `.md`: `community-manager.md` becomes `/careers/community-manager`.
4. Paste, change the details and the text, then follow steps 5 to 9 above.

## Close a role

Set `closesOn` to the last day people can apply, for example `closesOn: 2026-12-20`. The role stays open until the end of that day (Lagos time). After that the page hides the Apply button and the How to apply section and says "Applications for this role have closed.", and the role leaves the Careers list and Google's job search, within 15 minutes.

## Mark a role as filled

When the interviews are done and the person or people have joined, set `filled: yes`. The Apply button and the How to apply steps go, and the role leaves Google's job search. The role stays at the bottom of the Careers list, and its page and its row say "This role is filled. The interviews are done and our new team members have joined." instead of the interview date.

## Take a role off the site

To take a role off the site completely, delete its file (in the same way, as a pull request).
