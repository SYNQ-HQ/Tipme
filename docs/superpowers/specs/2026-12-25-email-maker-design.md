# Email maker, part 1: Christmas first

Status: approved by the owner with the second email (25 Dec 2026). Plan:
`docs/superpowers/plans/2026-12-25-email-maker.md`.

## Why

TipMe has never written to its users beyond automatic emails (welcome, codes, tips, reports). The
owner wants to thank everyone who signed up, starting with Christmas, and wants staff to be able to
design and reuse emails for any purpose, not one fixed "thank-you" type.

## Decided by the owner (25 Dec 2026)

- A general email maker with templates, not a thank-you type.
- A message like the Christmas one goes to every user with an email. This replaces, for these
  messages, the 14 Nov rule that News reaches only people who opted in.
- Christmas first, then the full maker.

## Approaches

1. **Christmas first, then the full maker (picked).** Part 1 is the audience rule, a template picker,
   names and the Christmas email. Part 2 builds on the same pieces.
2. Full maker first: one release, but Christmas passes.
3. Brevo's own designer: little to build, but copies users' details into Brevo, splits unsubscribes
   over two places and loses the second-person approval.

## Part 1

**A third kind, "For everyone"** (`update`), beside News and Service notice.

- Goes to every live account with a confirmed email, within the chosen audience. Deleted accounts and
  addresses that bounced or reported spam are left out, as today.
- Carries the settings link and the one-click unsubscribe header. Unsubscribing turns off these
  emails only.
- Needs its own switch: `mail_preferences.updates`, on by default, no row means on. Settings lists it
  as "Greetings, tips and updates from TipMe". Turning off guides does not turn this off.
- The rule is checked when queueing and again when sending, as for News.
- News stays opt-in and is for offers and promotions; its staff hint says so. Service notice is unchanged.

**A template picker.** The draft stores `template`, `picture` and `heading` (today the heading is
always the subject).

| Template       | Starts with                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------- |
| Greeting       | Picture, heading with the name, cards for a number, facts and a peek, a sign-off. No button |
| Tips and hacks | Heading, a line, numbered steps, one button                                                 |
| Plain          | Today's letter. Every existing draft is this one                                            |

Pictures in part 1 are a fixed list (see the Christmas email), served from `apps/web/public/email/`,
with alt text; with pictures blocked the words still read.

**The person's name.** `{name}` works in the heading and the text. It is the page's display name
(someone may be "DJ Kola", so it is not cut to a first word). With no page, the name and the comma
before it are dropped: "Merry Christmas." Names are escaped. Never used in the subject.

**Unchanged:** draft, preview (light and dark), test to me, second-person approval, 60 a minute, the
daily limit, stop, no double sends, audit without the words.

## The Christmas email (second version)

The owner found the first version bland: it needs a surprise, and proof that we are working and that
more is coming. Picture: `tipme-notes/email-maker/christmas-email-v2.png`.

- From: TipMe News. Subject: Merry Christmas. Someone wants to meet you.
- Preview line: Plus your TipMe number, and a peek at what's next.

1. **The surprise.** The furry heart from the redesign, never shown to users, in a Christmas hat,
   popping out of a present. "Merry Christmas, {name}. Someone wants to meet you."
2. **Something to keep.** "You are TipMe member No. {number}." Order of sign-up, worked out
   when the email is queued. Every account ever made counts, deleted ones too (changed while planning:
   leaving them out would move people's numbers, and we tell them the number is theirs).
3. **Proof.** "Since real tips opened on 2 November": 199 features and fixes built; our fee on each
   tip, 10% to 5%. Sources on 25 Dec: merged pull requests titled feat, fix or perf, some behind
   switches that are off; the fee in the code released on 2 Nov and now. Recheck the live fee in Ops
   before sending.
4. **The peek.** The redesigned Home, half out of its box, "Coming in 2027". A real
   screenshot with the amounts hidden, so no made-up money shows and it needs no "example" label (owner,
   25 Dec 2026).
5. **A favour.** "Our heart doesn't have a name yet. Reply to this email with one. We'll pick a
   favourite and tell you who named it." Replies reach support@usetipme.xyz. This is a promise: someone
   must read them, and we ask before naming anyone.
6. The sign-off, from the team at TipMe (owner, 25 Dec 2026; it named Saviour before).

The snow in the top picture falls (owner, 25 Dec 2026): a looping GIF of about 450 KB. People who asked their device for less motion get the still picture where their mail app allows it; old desktop Outlook shows the first frame.

So the Greeting template also needs: a black number card, two number stamps, a second picture and
headings between sections, and `{number}` beside `{name}`. Pictures on offer: None, Heart in a present,
New Home in a present. All are fixed files with alt text.

## Not in part 1

Adding and moving pieces, uploading pictures, more looks, saving your own templates (all part 2);
scheduling; messages inside the app; SMS or WhatsApp.

## What would make this a failure

An email that sells; one that ignores an unsubscribe; one that hurts delivery of sign-in codes, which
share the domain. So: send sparingly, and check bounces and spam reports in Brevo after the first one.

## Builder's notes

- Touches `packages/contracts` (kinds, draft fields, preference), `packages/mail` (one new bulk type;
  picture and steps in the poster letter, whatever `dashboard_poster` says), `packages/database`
  (migration: new columns, the `announcements_kind` check; audience, mailGate, unsubscribe),
  `apps/web` (Announcements form, Settings switch, unsubscribe words) and `docs/runbooks/admin-roles.md`.
- Open redesign pull requests may also add migrations: check number and journal time before merging.
- Tests first: who is included and left out, unsubscribing between approval and sending, names
  (missing, long, with HTML), an old draft rendering exactly as before.
- Before sending: the picture must load from the live site, and Announcements must not say
  "Announcement email isn't set up". Neither has been checked in production.
