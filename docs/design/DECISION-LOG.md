# Design decision log

## 2026-11-05 — States: the connection-failure copy

The owner approved changing the connection-failure wording (states plan
`docs/superpowers/plans/2026-11-05-states.md`, Task 17) with the plan's proposed
answers to its questions 1 to 4. The strings live in one file,
`apps/web/src/lib/connection-copy.ts`. A copy decision, not a regulatory approval.

1. **"Your code still works." is dropped** (it can't be proven: a first try that
   reached TipMe has used the code). Sign-in, both tries dropped: "That didn’t go
   through. The connection dropped before your code reached us. Tap Continue
   again."
2. **No "Your account and your money are safe."** TipMe's own faults say "This is
   on our side. Try again in a minute." on sign-in and welcome. On the tip form,
   before the redirect to the payment partner (the only way to pay), the line
   also says "You haven’t paid anything.": "This is on our side. You haven’t paid
   anything. Try again in a minute." Never on withdraw.
3. **Welcome says "Tap Continue"**, as its buttons read: "That didn’t save. The
   connection dropped. Tap Continue to try again."
4. **A code used by a dropped first try:** "That code can’t be used now. Tap Send
   a new code.", with the "Send a new code" key lit.

Unchanged from the plan: "You’re offline. Connect to the internet and we’ll send
your tip." (tip form, offline at the tap), "Your tip didn’t go through. The
connection dropped before it reached us. You haven’t paid anything. Tap Tip to
send it again." (tip form, both tries dropped), and on the receipt's "Connection
lost" slip "We’ll check again in a moment." or "You’re offline.".

## 2026-11-05 — Bank picker: search your bank (A) and the name check on its own (C)

The owner approved sections A and C of the `BankPicker` board
(`docs/design/redesign/boards/BankPicker.dc.html`) for the Get paid card:

1. Popular banks show as keys only when their code is in the partner's list.
2. Forgiving aliases. The alias list lives in code and is unit-tested.
3. Popular keys first, then A to Z. Microfinance and mortgage banks are grouped
   under "More banks", classified from their names.
4. Phones get a full-screen sheet with the search field focused.
5. The WAI-ARIA combobox and listbox pattern.
6. The name check fires once a bank is chosen and 10 digits are typed. It never
   fires again for the same bank-and-number pair. "Check again" shows only after
   an error.
7. All existing copy is kept, except "The payment provider can’t pay to this
   account. Please add another.", which becomes "Our payment partner can’t pay
   to this account. Please add another." By the owner's later ruling (5 Nov
   2026), the card's two other "payment provider" messages also say "our
   payment partner".
8. Users never see the provider's name.

Rulings on the plan's open questions (5 Nov 2026): popular keys stay code-only,
because the partner's live list could not be checked (staging is behind a
preview password that is not to be used), so a key whose code is missing simply
hides; badge colours are the board's, with initials only and no logos.

B (account number first) deferred until the payment partner confirms its codes
are CBN codes. Presentation only: the bank list, codes, name-check limit, email
code and bank-change pause are unchanged. No regulatory or partner approval is
implied (`docs/00-DECISIONS.md`).

## 2026-10-27 — Payer-total-only tip summary

At the product owner's direction, the public tip quote displays only the exact
amount the supporter pays. The fee breakdown, recipient net, and fee-policy
version are removed from that summary; quote calculation and payment behavior
are unchanged. This presentation conflicts with PRD v1.1's fee-treatment
disclosure requirement and no-hidden-fees principle. Revisit before enabling
real payments; live payments remain disabled.

## 2026-10-27 — Recipient onboarding and tip-purpose baselines

Accepted for PR #23: the public profile gains an optional structured tip-purpose
selector, while navigation, footer, and preview copy reflect the current
individual/business and test-mode experience. The selector adds a deliberate
step before the personal message; desktop remains the portrait-led composition,
and mobile remains a readable single sequence with no overlap. The Darwin and
Linux screenshot baselines were refreshed only after reviewing the CI
expected/actual/diff images at both sizes. This changes presentation only; it
does not change payment outcomes or provider behavior.

## 2026-10-26 — Production launch countdown

Approved for the public production hold: one focused TipMe composition with no
navigation, footer, email capture or preview language. The visual hierarchy uses
the established Physical/Editorial/Playful ratio: a warm canvas and raised timer
keys, an oversized human serif headline, and purple concentrated in the seconds
instrument. Copy is fixed to “A little thanks is almost here.” and “TipMe opens
at midnight in Lagos.” The exact semantic release time is
`27 October 2026 · 00:00 WAT` (`2026-10-26T23:00:00Z`).

The timer's four visual values are hidden from assistive technology; one combined
polite announcement changes no more than once a minute. Reduced motion removes
tile transitions. The 320px and 1440px renders were inspected against the image
board direction; the focused Playwright check passes axe, reflow, metadata,
no-store, route preservation and operational-exemption assertions.

## 2026-10-25 — Direction hierarchy

Approved: 60% Physical Interface, 30% Editorial Interface, 10% Playful Interface. Physical behavior is the foundation; editorial composition supplies humanity; play is reserved for meaningful acknowledgement.

## 2026-10-25 — Flagship slice

Approved: establish governance, tokens, primitives, typography specimens, and visual validation, then redesign the public recipient profile, tipping panel, and verified receipt. Payment behavior and the broader dashboard/operations redesign are out of scope.

## Open — D-09 typography

Exact fonts require rendered brand approval. Prototypes remain provisional.

## Open — reference custody

The original board is present in the design conversation but not the repository. Final parity cannot be approved until it is stored under `docs/design/reference/` with provenance.

## 2026-10-25 — Design Correction Directive 001: portrait-led profile

Approved by the product owner (Concept A is authoritative). The public profile is one composition: editorial serif headline at left, portrait as the anchor, a compact identity card overlapping the portrait's lower left, and a narrow tipping panel floating over its right edge. Mobile is a sequence — portrait, identity sheet sliding over it with the avatar straddling its edge, then the panel — not the desktop overlap compressed. Materials are differentiated by role on the profile only (stable portrait frame, subtle identity card, more pronounced floating panel); the selected amount key loses its glow but keeps its dot so selection is not shown by colour alone.

## 2026-10-25 — Black continuation action on the flagship profile

The directive overrides the constitution's purple primary action for this screen: the profile's Tip button is black, purple stays on selected amounts and brand details. Other screens keep the shared purple primary button until a separate decision.

## 2026-10-25 — Font tokens resolve from `<html>`

`next/font` variables were on `<body>` while `--font-interface`/`--font-editorial` are declared on `:root`, so both tokens were invalid and every page rendered in browser default fonts (the design-system baseline was Times). Variables now sit on `<html>`; Manrope and DM Serif Display render as `TYPOGRAPHY.md` states. Visual baselines were re-accepted for this reason. D-09 remains open.

## Resolved in part — reference custody

Column A is stored (`reference/concept-a-physical-interface.png`). The full three-column board is still absent.

## 2026-10-25 — Profile refinement round 2 (Concept A proportions)

The composition is a centred 59rem object with tracks measured from Concept A (headline 22, card overlap 4, portrait 26, panel 20; overlaps are percentages of their grid areas so it scales). Amount keys use the recessed tone; the panel title is small. On the profile only, the optional name and "remember tips" choices sit behind a closed disclosure so the panel ends within the portrait; they keep their labels, hints and behaviour, and the homepage form is unchanged.

## 2026-10-25 — Theme rollout slice 1: shell and onboarding

Approved direction (product owner): onboarding should feel human and stress-free, and the UI touchable and relatable; after sign-up, congratulate and welcome people with an onboarding event. Design: `docs/superpowers/specs/2026-10-25-theme-rollout-design.md`.

- Elevation roles are now tokens in `packages/ui/src/tokens.css` (`--edge-hairline`, `--shadow-frame`, `--shadow-card-subtle`, `--shadow-instrument`); the profile uses them.
- Continuation actions inside floating cards (tipping panel, sign-up/sign-in card, welcome) are black; the header's single primary action ("Create your page") stays purple, compact and without glow.
- The header's guest actions hide on dashboard routes through CSS (`body:has(.dashboard-page)`), because reading the pathname in the root header breaks prerendering under Cache Components.
- Welcome (`/dashboard/welcome`): greeting, three skippable steps with a live page preview, and a server-confirmed "page is live" settle. Practice tips and photo upload are deferred (backend decisions).

## 2026-10-25 — Theme rollout slice 2 (part 1): full-screen pages and public pages

- Every page's content fills at least one screen below the header (`--nav-height`); the footer follows on scroll. The canvas is now the page background everywhere.
- Public titles use the editorial serif with no purple italic accent words; eyebrow labels are sentence case, not tracked capitals.
- Home reuses the profile composition (copy, a real portrait, the working tipping instrument); people are shown as portraits with overlapping cards instead of illustrations; numbered steps remain because they are a real sequence. The black closing band became a raised card.
- The profile panel styles are shared as `.tip-instrument` (profile and home).
- Copy corrected where it had become untrue: fees are shown (illustrative) in the preview; the third step and the about page now describe pretend checkout, saved tips and accounts accurately. The about-page wording is a transparency statement and needs product-owner review.

## 2026-10-25 — Theme rollout slice 2 (part 2): header, footer, receipt

- Header sits on the canvas (no white bar); "Sign in" is a raised secondary key, "Create your page" the single purple action; on narrow screens the menu opens as a floating raised card.
- Footer is one raised card with links grouped as TipMe / Get started / About; the preview line now reads "Pretend payments only" (the old "No payments available" was untrue).
- `--shadow-raised-signature` and the primary hover no longer glow: purple material shows through an inner edge and a tight contact shadow.
- Receipt: floating card, serif headline, black continuation, and the purple settle only for a provider-confirmed `paid`. The pretend checkout stays deliberately neutral (it stands in for a third party's page).

## 2026-10-25 — Theme rollout slice 3: dashboard

- Dashboard home is two columns: the balance as an instrument card (ink numerals; Withdraw black, QR and share inside it), performance in recessed wells with neutral bars and only the latest day purple, recent tips in a raised list; beside it the recipient's own page card (live state; "Finish setting up" back to the welcome while offline), the weekly teaser and moments as quiet cards.
- Section navigation and tip filters are segmented controls (the current one raised); dashboard titles use the editorial serif, card titles quiet interface type; saving or continuing inside a card is black.
- The shared neutral notice is a raised surface with a purple edge instead of a lavender band; status tags use state tokens instead of raw colours.
- The QR card's purple is the recipient's chosen print style (a product feature) and stays.

## 2026-10-25 — Theme rollout: remaining pages

- Recovery uses the sign-in stage; email confirmation is one centred card. The profile loading state draws the profile's own silhouette (it previously referenced a removed layout class).
- QR styles are tactile keys (raised with a purple edge when chosen); the print view and QR page use serif titles. The notification bell is an authored SVG icon, its panel a floating card; toasts use the instrument shadow.
- Staff area: section titles are quiet interface type (scoped to `.ops-page`), metric tiles inherit the card materials. The black "Staff area" banner and the purple funnel bars stay: they mark a privileged context and show data.
- The shared empty state uses a smaller mark and a serif title. The development inbox uses raised message cards.
- Emails are plain text (subject and body only) with no visual template, so there is nothing to theme yet; branded HTML emails would need a decision on a messaging provider (D-11).

## 2026-10-25 — Master wordmark and short links

- The wordmark is the product owner's master SVG (`apps/web/public/brand/tipme-wordmark.svg`), rendered from one set of paths in `components/brand.tsx` by the header, footer and share image. Nunito is no longer loaded; the favicon (`app/icon.svg`) is unchanged.
- `/handle` (any case) is a 308 to the canonical `/@handle`, issued by the request proxy so scanners and crawlers see a real redirect; only the QR marker carries over. Single-word routes and public folders must be reserved handles (enforced by `apps/web/test/short-links.test.mjs`); likely future page names were reserved too. Reserving only blocks new claims: check the live database for existing holders before release.

## 2026-10-25 — Error, staging and loading screens; staff charts; favicon

- Missing pages, unavailable profiles and failures share one `QuietScreen` card (serif title, one plain sentence, black primary action). New `app/error.tsx` and `app/global-error.tsx` replace Next's bare default; the site 404 no longer claims every missing URL is a profile.
- The staging password page keeps its strict policy and behaviour but uses the canvas, a raised card, the inline wordmark and a black action (system fonts: the policy blocks font files).
- Loading placeholders are recessed wells instead of flat grey bars.
- Staff charts: text moved out of stretched SVGs into HTML (labels were distorted and overlapped at wide widths); lines use non-scaling strokes.
- Favicon: the wordmark's heart, white on a purple tile, measured and centred.

## 2026-10-26 — Merged with dev: dev's features, this branch's design

- dev had built page reports, profile photos (converted on the server), tips search, notification choices, admin search and Free/Pro pages (PR-012, PR-013). Where both branches built the same thing, dev's version is kept and wears this branch's design; this branch's duplicates were removed.
- Kept from this branch: the whole visual design, CSV export of a recipient's tips, staff-set fees and staff-granted fee-free tips (ADR-0014, migration 0038, on the admin Pages screen), and no automatic fee cuts or cash rewards from milestones.
- One fee line everywhere, as dev shows it: "TipMe fee (10%, includes processing)". The CSV has one fee column to match.
- The demo pages keep their portrait photos (`/portraits/*.webp`), described as fictional demo recipients; uploaded photos are described as "Photo of {name}".
- dev's "Report this page" quiet button sits under the preview note, aligned with it.

## 2026-10-27 — Business interest page composition

- The coming-soon page uses one centred editorial column with deliberate vertical rhythm between the eyebrow, headline, lede and primary action. The voluntary interest form sits in a raised card at the same width, with a mobile-safe stacked layout.

## 2026-10-27 — Recipient onboarding path

- The homepage now explains the recipient journey beside the Ada tipping demo: create a personal link, make the page recognizable, and share the link or QR. The primary action continues to `/sign-up`; the demo remains explicitly identified as fictional.
- New recipients with no tips see a dashboard checklist for profile details, publishing, sharing, and payment setup. Profile photos remain optional; payment setup is clearly marked unavailable until provider and funds-flow approvals are complete.
- The dashboard states that payments remain in test mode and real payment/payout setup is blocked on provider and funds-flow approvals.
- Business interest is a mailto draft to the owner's provided inbox (`usetipme@gmail.com`), not a server submission. The visitor must choose to send it; TipMe does not persist the form value.

## 2026-10-27 — Public page before tips are ready

- While the owner hasn't finished the payment account that new tips need, the profile's tipping panel shows "<Name> can't receive tips just yet." with one line of explanation, in place of the form. Same panel material and position as the form, so the composition holds; no badge and no button, because the supporter has nothing to do.
- Said before the supporter chooses an amount, never after they press Tip.

## 2026-10-27 — Owner attention

- Anything that stops an owner earning (payments not set up, unfinished or being checked, an unconfirmed email blocking payment setup, the page offline) appears above every dashboard page as the shared neutral notice, one per issue, most urgent first, each with one primary button that names the fix. It disappears as soon as the problem is gone. The welcome flow does not show it.
- The dashboard tab that leads to the fix carries a small purple dot, announced to screen readers as "(needs your attention)". Purple is the signature material, used here as a mark, not a fill.
- Tone is encouraging, not alarming: the neutral notice, not the error tone, because nothing has gone wrong yet; the owner has a step left.
- When payments need the owner's own provider account, the first-day checklist shows the real payment step instead of "Coming later".
- Withdraw says up front when the balance cannot be paid out yet, and shows no amount form.

## 2026-11-01 — Experience and motion

- `EXPERIENCE-AND-MOTION.md` sets how screens move, on the existing motion tokens, with no new runtime dependency. Drafted at the owner's request; its specifics await the owner's review.
- Money never performs: balances don't count up, and no animation implies a payment or withdrawal has progressed past its recorded state.
- The Appreciation Moment plays once per confirmed tip, and is the only celebration. A paid withdrawal is deliberately quiet, because it's the person's own money.
- No parallax or scroll-tied animation on money screens; the home page alone may use one-time section entrances.

## 2026-11-01 — Public page leads with the person and the tip

- The owner approved this on 1 Nov, with the mockup's Main, Phone and PhoneClosed boards: the cover-led page replaces the portrait-led Concept A on `/@handle` only. This supersedes the 2026-10-26 "Report this page sits under the preview note" placement. "Portrait-led identity" in the constitution now means the profile photo here; other surfaces keep their compositions.
- The page opens with the logo, then the cover. The profile photo overlaps the cover's edge, appears once, and shows initials in the same circle when there is none. Its ring is solid canvas, because it sits on any of the 24 covers.
- The site's navigation and footer links are hidden on `/@handle` only (CSS). The page's own footer is "Report this page", quiet Privacy and Terms links in every state (owner's ruling, because this page takes payment), and, except on Pro pages, "Get your own TipMe page".
- Phone Tip bar: the form's own submit button, fixed to the bottom, so there is one action and one accessible button. It hides while a typing field has focus, because the keyboard needs the room; a select opens none, so the bar stays. It carries the amount, the confirmed total and, directly above the button, the same notice as the wording under the button, so a pilot notice is always seen before paying. Scroll padding and page padding follow its height. Closing an Android keyboard ends the editing, so the bar comes back. Browsers without `:has()` keep the button in the form.
- The page no longer streams a silhouette (`instant = false`, no `loading.tsx`): the name and photo are in the first paint and work without scripts. Unknown and moved handles still answer 200, because Partial Prerendering sends the root shell first; a real 404 or 308 would need an API call in the proxy on every profile request. The cost is that a cold cache waits for the API before anything shows.
- While a tip is starting, the form's transitions are switched off: only the button's label changes.
- On phones the panel fades without rising 12px, because a transform on the panel would carry the fixed bar with it.
- Kept from the existing form rather than the mockup, because the checkout flow and its tests depend on them: the "Other" key that reveals the amount field (replaced on 2 Nov 2026, see below), and the purpose select. Awaiting the owner's view on one open question: amount keys above the bio on phones (for now the bio comes first). The other, preselecting ₦2,000, was decided on 2 Nov 2026 (see below).
- The trust line says "handles your payment" rather than "your card", because bank transfer also exists.

## 2026-11-01 — Cover colour exception

- Covers may use colours beyond `#7A32F9`, `#FFFFFF` and `#000000`: the catalogue's tones and the pattern artwork. It is a narrow exception to the locked palette, for the person's own decorative picture only. Controls, text and TipMe's own surfaces keep the locked colours and the tokens, and nothing that carries meaning sits only on a cover.

## 2026-11-02 — Cover designs and colours

- Settings has one Cover card: a live preview, "Upload your own photo", 24 designs (six hearts, eighteen patterns) and, only for designs that take them, a colour group. Colours carry visible names beside the swatch, never colour alone. Nothing is saved until "Save cover".
- Selecting a design or colour changes the preview at once, crossfading in 240ms (150ms for a colour change). Hovering or focusing does nothing. Reduced motion replaces the crossfade with an instant change. Saved shows in place for 2 seconds.
- An uploaded photo beats any design. While one exists the card says so, says which design is saved, and offers "Remove photo", rather than letting a choice appear to do nothing.
- A saved design or colour the catalogue no longer holds opens as "nothing chosen" (neutral colour), and the page shows the automatic design. "If you don't choose, we'll pick one for your page." shows until a design is saved.
- The preview of an uploaded cover is read from the account's own route, so it works while the page is not live.
- Violet and lilac are offered only as a person's own choice (see "Cover colour exception"). Covers are free; this is a builder's call from the spec, not an owner decision. The list of designs awaits the owner's review.
- Settings had content wider than a 360px screen (a file input held the Photo card 402px wide). Cards now use a shrinkable single column, and the test measures every element at 360 and 320.

## 2026-11-02 — Owner changes to the public tip page

- **₦2,000 starts selected.** The owner chose this on 2 Nov 2026. It is a product default, not a regulatory approval, and no D-item is affected. The amount keys start on ₦2,000 where the page offers it. A page whose own amounts lack ₦2,000 (a Pro page) starts on the preset closest to ₦2,000, the lower on a tie (owner's change, 2 Nov 2026, also a product decision with no regulatory approval and no D-item affected). The starting amount is not a choice: a page view requests no quote and sends no `amount_selected`. The first tap on Tip then fetches and shows the total for that amount without paying, and the next tap pays, so nobody starts a payment without having seen the total. Tapping an amount, including ₦2,000 again, counts as choosing. Closed pages ("Tipping opens soon") have no form, so nothing changes there.
- **The mode wording appears once on a phone.** With the fixed Tip bar showing, the bar carries the test-mode line or the live pilot notice (with its help link) directly above the button, and the copy under the button is removed from view and from assistive technology. Everywhere else (desktop, short screens, browsers without `:has()`) the bar copy is removed and the copy under the button stays. The live pilot notice therefore always sits beside the money action.
- **The compact tip card (owner-approved, 2 Nov 2026).** A product and visual decision, not a regulatory approval; no D-item is affected and nothing about how a payment works changed. Closed, the card is the keys, a full-width "Other amount" field, the celebration tick box (when there is a moment), one disclosure and the Tip button. Message, reason, name and "remember" all sit behind "Add a message, reason or your name", which opens in 240ms on opacity and transform only. Full amounts always (₦100,000, never ₦100k): keys per row follow the longest label and the card's width, and no key is left alone on a row. The minimum now reads in the field's label.
- **One trust line, and one partner line beside the Tip action.** The card says "No account needed. You pay exactly this amount." (wording of the later one-tap decision below). Directly under the Tip button, in the phone's bar too, on every page that takes tips and in every mode that can pay, one line says who handles the payment and where it is confirmed: live, "Our payment partner handles this. You'll confirm on its page."; test mode, "A test page stands in for our payment partner. Confirm there.", because no real partner takes a test tip. It is said once, and never names a provider. The coordinator's ruling on 2 Nov 2026, after review found supporters could reach the provider's page without being told; no legal opinion was taken. The "Test payments" badge is gone from a person's page, so test mode is said once, in the wording by the Tip button; Home keeps it.
- **The celebration moved.** The announcement sits in the identity column under the bio, above the links (before the card on a phone), only where the form can add to it. In the card, a tick box "Add to the celebration" starts unticked and sends `celebrationMomentId` exactly as the old button did.
- **Go on a phone's keyboard doesn't start a tip** while the Tip bar is stepped aside: it closes the keyboard and brings the bar and its amount back. On desktop Enter in a text field pays the amount shown, as the button does.
- **Sticky while it fits.** The panel stays in view on desktop only while it fits the window. A taller one (details open on a short window) scrolls with the page so the Tip button is always reachable; the scroll position compensates so what is on screen doesn't jump.
- **One tap pays, and the supporter sees only the amount (owner's decision, 2 Nov 2026; supersedes the "first tap shows the total" rule and the "You pay" line above).** A product decision, not an approval: D-05 is still not approved. "Tip ₦2,000" goes straight to payment. The public page and checkout show no "You pay", no total step and nothing about what the recipient receives. This is honest only because the charge equals the tip on every path: `priceTip` takes TipMe's share off the tip, proved for normal, fee-free and staff-set-share quotes in `packages/domain/test/fees.test.mjs` and `quotes.test.mjs`. If that ever changes, this decision must be reopened. The quote is fetched on the tap; the form refuses to charge if the server's tip or payer total differs from the amount shown. A ready quote and its draft key are reused on a retry, so a retry replays one tip. Choosing an amount quotes nothing, and the 500ms pause is gone. The trust line is "No account needed. You pay exactly this amount." It never says the recipient receives all of it, and never says "no fees". Recipients still see fees and what they receive.
- **Covers have more presence.** Every heart colour has a deeper tone (at least 1.45:1 against its base) and a clearer line (at least 2.5:1, under 4:1 to stay calm), and the dark design is lighter against its base. Outlines are 3px, up from 2. Geometry, assignment by handle, the pattern images and uploaded photos are unchanged.

## 2026-11-02 — Automatic covers use rich colours

- **Owner decision, 2 Nov 2026: a page with no chosen cover gets a rich colour.** It is a product and visual decision, not a regulatory approval; no VALIDATE item is touched and it needs none. Violet, forest, ocean or rose is picked by the handle, so a new page looks finished from day one. Before, the automatic covers were dark, scattered/neutral and large/neutral.
- **How it is picked.** The design is still chosen by the handle (32-bit FNV-1a, spread over three designs). The colour reads a finalised copy of the same hash, so it does not follow the design and all twelve pairings occur about equally (a test prints the spread over 2,400 handles). Nothing is stored: pages with no chosen cover change on their next view, and `cover_design`, `cover_colour` and the uploaded photo are untouched. A design or photo a person chose, and a chosen design's saved colour (or neutral), stay exactly as they were.
- **The dark design leaves the automatic set; its heart is unchanged.** Dark takes no colour, so a third of pages would have skipped the decision, and lightening its heart would restyle every page whose owner chose Dark. The third automatic design is now "Rising hearts" (a filled heart design, like the other two). Dark stays in the catalogue for anyone who picks it. Handles that had the old third design now have Rising hearts, in a colour.
- **A page that changes its handle may change look.** The pick follows the handle, as it did before, so a rename can give a different design and colour. The old handle redirects to the new page, which shows the new look. Choosing a design in Settings fixes it.
- **Legibility.** Nothing is written on a cover. The name, share button and bio sit on the page's canvas, the photo's ring is the solid canvas (at least 3:1 against all four colours), and the panel is an opaque surface. A test asserts that no text or control sits on the cover except the photo and the panel.
- **Settings shows what the page shows.** "Let TipMe pick" previews the handle's design in its colour and says it in words ("Now: Rising hearts in Violet"). Violet and lilac remain offered as a person's own choice.

## Home hero names global payments (owner's decision, 3 Nov 2026)

The redesigned home page says "Your personalized link and QR code to receive global payments (USD, EUR, GBP, NGN, Stablecoins)", as on the `ScreenHome` board. The owner chose this wording knowing TipMe takes naira only today ("use global payment. We'd work on that soon"). It is a product and copy decision, not a regulatory approval: payments in other currencies and stablecoins are not built, and nothing in `docs/00-DECISIONS.md` approves them.

## Home's example card starts on ₦5,000 (owner's decision, 3 Nov 2026)

The example card in the Home hero shows ₦5,000 chosen and a "Tip ₦5,000" button, as on the `ScreenHome` board. The owner said on 3 Nov 2026: "it should start selected at 5k". It is a picture of a tip page, not a working one. Real tip pages keep "₦2,000 starts selected" (2 Nov 2026). A product and visual decision, not a regulatory approval; no D-item is affected.

## Home's example cards come alive on desktop (owner's request, 3 Nov 2026)

After seeing Home in the live preview the owner asked for: the example card centred on a phone; the example QR matching the board (navy dot code on a white card over the Indigo Grid cover); and "an easter egg in the desktop view ... something cool that a user can find out ... the cards flip or something. They should have an animation going on there." A product and visual decision, not a regulatory approval; no D-item is affected, and nothing is paid or sent.

- **Where.** Wherever there is a mouse (a fine pointer that can hover), at any width; below 75rem only Ada's card is shown, and it still drifts, flips and sends hearts. Phones and touch screens get the still picture. (Widened 3 Nov 2026 after the owner looked in a laptop window narrower than 75rem and saw nothing move.)
- **Ambient.** The three cards drift on a slow, offset loop (a few pixels, under two degrees) and the QR card bobs. Transforms only.
- **Carousel and flip.** The three cards are a carousel. It opens with Zainab in the centre, Ada to her left and Tobi to her right (the owner, 3 Nov 2026: "It should be centered on load"); below 75rem, on phones and narrow windows, only the centre card shows, so every device leads with Zainab (the owner, 3 Nov 2026: "the devices need to lead with zainab"). Clicking a side card turns the carousel one place, so that card slides to the centre face up and the others move round. Only the centre card turns over: clicking it turns it in 3D to a postcard from that example person (see "Postcard backs" below); clicking again turns it back, and it turns back on its own if it leaves the centre. The three cards are alike: each has the three standard amounts, a Tip and the hidden thank-you, so the centre card is always the biggest and the cards change size as they move (a side card is 82% Later the same day: "the one in the center should always be the biggest ... They should all have amount buttons when in the middle ... and they should have the easter eggs too."). Keys and Tip work only on the centre card; to one side, clicking them brings that card to the centre. (The owner, 3 Nov 2026: "When a card is clicked, the carousel moves and that card becomes centered, its only the center card that can flip." This replaces the same day's "one card at a time, turned card to the front". Later the same day: "the one in the center should always be the biggest ... They should all have amount buttons when in the middle ... and they should have the easter eggs too.")
- **Step pictures on hover.** Hovering a "How it works" step makes its picture act out the step: hearts rise from the avatar over the cover, the QR lifts and a scan line passes over it, tips arrive and their hearts beat, the amounts are pressed in turn and then Tip, the big heart beats. Mouse only, with motion welcome; transforms and opacity only; the pictures stay aria-hidden. (The owner, 3 Nov 2026: "We need some activity/animations on the top of this cards when hovered, e.g the hearts could react or something.")
- **The Pro badge.** A Pro page wears a small raised purple "Pro" tag with a gold spark (`ProBadge` in `@tipme/ui`). On a real page it follows the handle under the name, shown only when the page's plan is Pro, and stays out of the name heading. A shine passes over it once soon after the page shows and again when pointed at, only where motion is welcome. Zainab's example card wears it on Home. It names the plan, never a price; how Pro is bought is still open in `docs/00-DECISIONS.md`. (The owner, 3 Nov 2026: "a premium/in style pro badge ... a component we'd display on our user's page when they subscribed to pro.")
- **Zainab's own amounts and cover.** Zainab's example page shows that an owner can set their own amounts and bring their own cover: her keys are ₦100k, ₦500k and ₦1M (short, so ₦1,000,000 fits a key), with ₦500k chosen, and her Tip and thank-you give the whole amount ("Tip ₦500,000", "Thank you for the ₦1,000,000!"). Her cover is a quiet, warm photo of late sun through blinds on a plaster wall with a palm's soft shadow, unlike any of TipMe's cover designs, so it reads as one she uploaded. It was rendered for this page, not taken from a stock library. (A neon version came first; the owner found it loud and childish and asked for an adult, premium feel.) (The owner, 3 Nov 2026.)

### 2026-11-03 — How it works is a section of Home, not its own page

The owner: "The how it works nav links should smooth scroll to this section in the homepage, we don't need a seperate page when the homepage already covers that information." The header, footer and legal-page links go to `/#how-it-works`; on Home the page glides down to the steps (instantly with reduced motion). `/how-it-works` permanently redirects there, and leaves the sitemap. A product decision; no D-item is affected.

- **The hidden moment.** "Tip ₦5,000" on Ada's card (or another key first, then Tip) sends hearts up from the card and turns it to "Thank you for the ₦5,000!" with the chosen standard amount, then it settles back after a few seconds. No request, no navigation, no payment.
- **Still decorative.** The stack stays hidden from assistive technology and holds nothing focusable. (The caption "Examples, not real people." under it, and under the Individuals page's examples, was removed on 3 Nov 2026 at the owner's request: "We need this off 'Examples, not real people.' the website.") The turned card carries no "Example" tag (removed with the caption, 3 Nov 2026). Reduced motion: no drift and no hearts, and a flip is an instant swap. Forced colours keep each face's edge.
- **Postcard backs.** A turned card's back is a postcard from that person (the owner, 3 Nov 2026: "This can't be the final design of the text in the hero cards", then, shown a mockup, "The postcard design is better, let's go."). Top to bottom: their avatar with "A note from {name}" over their role; a perforated postage stamp, top right, holding their own cover, with a small purple "TipMe" postmark and cancel lines over its lower-left corner; the note in DM Serif Display, centred in the space, under a purple opening quotation mark (a tip's "Thank you for the ₦…!" takes its place); a rule, then their name as an italic signature and `usetipme.xyz/@{handle}` as plain text. It replaces the "Example" label. The back stays the paper face; forced colours give the stamp a plain line edge.

### 2026-11-03 — An open page offers a refresh after an update

The owner: "add an update on the UI so the current user knows that there has been an update and then clicks on it, so it updates the UI." A product request, not a regulatory approval; no D-item is affected and nothing is paid or sent.

- **What it does.** Each build carries a version (the host's deployment id or commit, else the git commit, else the build time), baked into the page and returned by `GET /api/version` (`{ "version": ... }`, never cached, nothing else). An open page checks it when the tab becomes visible again and every 5 minutes while visible, never while hidden. A failed or odd answer is ignored without a sound.
- **What the person sees.** When the versions differ, a small raised card says "TipMe has been updated." with a black "Refresh" and a quiet "Later". It never reloads by itself, since someone may be typing a note or mid-tip. "Later" hides it until the version changes again.
- **Where.** Bottom left, announced politely (`role="status"`), 44px targets, no animation, an edge in forced colours. On a phone it lifts above the profile page's fixed Tip bar and sits under the phone menu. `next dev` never shows it.

## 2026-11-03 — The terms say a username can be taken back, with notice

- **Owner decision, 3 Nov 2026.** The terms gain a "Your username" section: TipMe may take a username back when it needs it (for example to protect a brand, a public figure or one of its own names), telling the person at least 7 days before, by email or on their dashboard when they sign in, saying why and asking them to choose a new one; if TipMe cannot reach them either way within 14 days, it goes ahead (owner, 3 Nov 2026, so the notice cannot be dodged by never adding an email; 14 days, shortened by the owner from 30). Their page, tips and balance stay theirs; links and QR codes with the old username stop working; if they have not chosen by then, TipMe gives the page a new username and emails it. TipMe may act sooner, or without notice, for impersonation, a trademark infringement, or where the law requires it.
- **The tool that does this is not built yet.** Staff reserving or taking back usernames from the admin area is planned after the screen redesign. Until then this is a stated policy, carried out by hand. It is not a regulatory approval, and the full terms still need a lawyer.

## 2026-11-03 — The terms state the fee

- **Owner decision, 3 Nov 2026: the 10% fee is stated in the terms.** The terms page was a placeholder with no fee disclosure. It now has a Fees section: a supporter pays exactly the tip, with nothing added; TipMe keeps 10% of each tip unless a different fee has been agreed with the recipient (a staff-set share, ADR-0014), and processing is paid from that share, so a ₦5,000 tip leaves ₦4,500; the smallest tip and the smallest withdrawal are ₦2,000, unless the whole balance is withdrawn; withdrawing is free, because a payout's provider fee is TipMe's cost (`packages/domain/src/ledger.ts`). Every figure follows `FEE_POLICY_V1` and must change with it.
- **This is disclosure, not approval.** It states the flat 10% that D-05 already decided. Refunds and chargebacks are still OPEN under D-05, so the terms say nothing about them. Entity, jurisdiction and the rest of the terms still wait on D-02 and D-07, and the page still says the full terms are being finalised. It no longer says they will come "before TipMe takes real payments", because real payments are live. The full terms need a lawyer.

## 2026-11-05 — Admin menu: a grouped sidebar and a phone Menu sheet

- **Owner's request, 5 Nov 2026** ("the admin restyle"). A visual decision, not a regulatory approval; no D-item changes, and no permission, staff action or audit changes. Boards: `docs/design/redesign/boards/OpsShell.dc.html` and `OpsPages.dc.html`.
- The OpsShell board's grouped sidebar (desktop, from 1024px) and Menu sheet (below) replace #126's one-row scrolling menu. Groups, in order: Overview and Approvals; Work (Issues, Search, Pages, Usernames); Numbers (Visibility, Market); Email and records (Providers, Email, Audit log); Staff (People, Roles, Your access). Each person still sees only the links their permissions allow.
- The site header and footer are hidden in the admin area only once access is granted, so a non-staff visitor still sees the ordinary missing page, and the sign-in and authenticator steps keep the site's header.
- The Approvals link carries a purple count of the waiting requests this person can decide now (never their own); no count when the list can't be read.
- Group labels use the secondary text colour, not the board's `#8A867E`, which is under 4.5:1 on the canvas at 12px.

## 2026-11-05 — Make it yours: a Pro accent, and the thank-you slip

- **Owner's request, 5 Nov 2026.** A product and visual decision, not a regulatory approval; see `docs/00-DECISIONS.md` ("Make it yours"). Boards: `docs/design/redesign/boards/ProCustomise.dc.html`, `ProStartAmount.dc.html` and `AppreciationDetails.dc.html`.
- **The accent exception.** On a Pro page whose cover has a colour, only the selected amount key (and its corner dot) and the pinned note's quote mark and "Pinned by" tag take that colour. The Tip button stays black, and the wordmark, focus rings, links and the Pro badge stay brand, so purple remains the signature material and paying always looks the same. A photo or colourless cover, and every Free page, keep TipMe purple. Text on the tinted key switches to black where white would fall under 4.5:1, and the key keeps an edge of at least 3:1 against the tip panel.
- **The thank-you slip.** The receipt keeps its heading ("{name} got your thanks.") and adds the recipient's line under it as a quoted slip: Paper on Free; Paper, Violet (TipMe purple, white text) or Night (`#141210`, white text) on Pro, with an optional first-name signature. The quote mark is decorative. In forced colours the slip keeps a 1px edge.

## 2026-11-03 — Live updates: the tip pop-up, a background-tab sound, public pages stay as they are

The owner's answers to the live-updates design
(`docs/superpowers/specs/2026-11-03-live-updates-design.md` §14):

1. **The pop-up names the supporter and the amount** ("You got a tip · NGN 1,800.00 from Chidi"),
   from the notification's own title and body, once, through the bell's one polite announcer (at
   most one a minute; more become a count, "3 new tips"). A Settings switch, "Hide who tipped and
   how much in pop-ups", is for shared screens and shop counters: on, the pop-up says only "You got a
   new tip", and the tips list still shows the details. Off by default, per account.
2. **A new paid tip in a background tab plays one soft sound.** Never for anything else, with no
   browser notification and no permission prompt. It plays only while the tab is hidden, only after
   the person has clicked or typed on the page once (browsers block audio before that; it then
   fails silently), and only for a tip the API reports as paid. "Sound for new tips" in Settings
   mutes it; it is on by default, per account. Reduced motion has no bearing on sound. The file is
   ours (`scripts/make-tip-sound.mjs` writes `apps/web/public/sounds/new-tip.wav`: two quiet sine
   notes, half a second). The switch is on/off only: a choice of sounds was shown on the design
   canvas but is not approved.
3. **Public pages are not live.** An open public page refreshes on its next load; checkout re-checks
   on the server and refuses safely if something changed.

EXPERIENCE-AND-MOTION §4's Sound row changes accordingly; §7.2 (no sound with reduced motion, for
the appreciation moment) is unchanged.

## 2026-11-04 — Animated covers

- **Owner decision, 2 Nov 2026, confirmed 4 Nov 2026.** A page's cover can be animated. A product and visual decision, not a regulatory approval; no D-item is affected and nothing about payments changes.
- **Free and Pro.** Free: Drifting, Rising and Ripple, which play once. Pro: all six (adding Pulse, Night sky and Sunrise), in every cover colour, with "Plays once" or "Slow loop". Automatic covers never animate.
- **Timings.** Plays once 2800ms; Slow loop 8000ms, infinite alternate; both `--ease-physical` with a 0 to 600ms stagger. These are an exception to the stagger limit in EXPERIENCE-AND-MOTION §3.
- **Freeze rules.** The cover pauses on the first use of the tip form and stays paused for that view; it also pauses off screen. Reduced motion, forced colours and print show the still frame.
- **Lock.** The server refuses Pro-only choices from Free pages. A page that leaves Pro shows the still frame and keeps its choice.
- **Performance.** Transform and opacity only; profile LCP stays under 2000ms in `pnpm perf:lab`.

## 2026-11-05 — Emails

- **Owner decision, 5 Nov 2026.** The four email boards (`EmailTip`, `EmailAccount`, `EmailSecurity`, `EmailReports` in `docs/design/redesign/boards/`) are approved for building: every email TipMe sends moves into the new paper-and-slab frame. A visual and copy decision, not a legal, regulatory or provider approval; no D-item changes and nothing about fees, payouts or the ledger changes.
- **Emails load nothing remote.** The serif is Georgia, not DM Serif Display, and the heart is a text glyph. A remote font or image would tell a third party when an email, security mail included, is opened.
- **Tip notes never appear in email** (`schema.ts`: tip messages are never copied elsewhere). The boards' quoted notes are not built; the tip email may only say that a note exists.
- **Codes in cells stay one copyable string**, so copy, paste and code autofill still get the whole code.
- **Nothing private in a subject or preview line.** No code, link, address, name, bank or device in a subject or the hidden preheader; the tip amount in the tip email's subject is the one existing exception.
- **Plan:** `docs/superpowers/plans/2026-11-05-emails-and-admin.md` (PR M1 is the frame and blocks with today's words; PR M2 is the boards' compositions).

## 2026-11-06 — App icons

- **Owner-approved board, 5 Nov 2026** (App icons). A product and visual decision, not a regulatory approval; no D-item is affected.
- **The tab icon stays flat.** `icon.svg` (the purple tile and the white heart) is unchanged. Depth (a soft top light and a darker lower edge) appears only on the home-screen sizes, 180 px and up.
- **Files.** `apple-icon` (180 × 180, full bleed; iOS rounds it), `/icons/192.png` (rounded tile, corner 28/120, transparent corners, purpose `any`) and `/icons/512-maskable.png` (full bleed, the heart inside the centre safe circle, purpose `maskable`). All drawn by TipMe with `next/og`; one heart path (`HEART_MARK`) shared with `icon.svg`.
- **Manifest.** `/manifest.webmanifest`, name and short name "TipMe", `start_url` "/", `display: browser`, theme `#7A32F9`, background `#FFFFFF`. `browser` because the manifest adds no offline or app features, and it keeps the address bar, including on the payment partner's page.
- **Gates.** The launch gate and the preview password leave exactly these four paths open, as they do `icon.svg`.

## 2026-11-15 — The claim moment stays

- **Owner's feedback and choice, 15 Nov 2026** ("it pops in and pops out"; it stays until they move on). A visual and interaction decision, not a regulatory approval; no D-item is affected. It replaces the hand-over rules in the 6 Nov entry below; the trigger, copy, hearts, vibration and one-time marker are unchanged.
- **No timer.** The scene plays (fall, land, stamp, hearts, words; 0–1200ms) and stays. There is no rise-away and no `CLAIM_MOMENT_MS`.
- **What ends it.** "Continue", Escape or Enter (not a held key's repeats). Tab moves focus round inside the moment (it is `aria-modal`); no other key ends it. A tap anywhere ends it only from 800ms (`CLAIM_TAP_ARMED_MS`: the card is down at 550ms, plus a guard), so the claim tap, or its late click on a phone, never dismisses it. Focus then goes to the hello heading, as before.
- **No ring on the heading.** The heading takes focus so screen readers start there, but it is not a control, so it draws no focus ring, however the claim was made (as `main` and the settings chapters do). Keyboard focus on "Continue" keeps its ring.
- **The stamp has its own row** between the link and the amounts, tilted 4°, so it never covers the amounts or the Tip button's words at any width; the longest username wraps to two balanced lines.

## 2026-11-06 — The claim moment

- **Owner-approved board, 5 Nov 2026** (Sign-up celebration). A product and visual decision, not a regulatory approval; no D-item is affected and nothing about payments changes.
- **Trigger.** The moment follows the server's 2xx for `POST /v1/me/page` and nothing else. The claim leaves a one-time marker (the handle only) in this tab's session storage; the welcome reads and deletes it on mount. A reload, another tab or another device finds nothing, so the moment plays once and needs no "seen" record. Without session storage there is no moment.
- **No name.** No name is known at claim time, so the copy is "@handle is yours." and "Welcome to TipMe. People can start thanking you the moment your page is online." The card shows the handle as the name.
- **Purple hearts.** Six hearts rise once in TipMe purple: a new page has picked no colour yet. No confetti (FeedbackMoments).
- **Timeline.** 1600ms in all (`CLAIM_MOMENT_MS`): the card falls (0–350ms) and lands (350–550ms), the stamp presses (550–800ms), the hearts rise and the heading fades in (800–1200ms), then the scene rises away (1200–1600ms). An exception to the acknowledgement duration in EXPERIENCE-AND-MOTION §3, as the claim is the first-day milestone. Any tap, any key, "Continue" or Escape hands over at once; focus goes to the hello heading.
- **Vibration.** One 30ms buzz as the card lands, where the device allows it; never with reduced motion. An exception to the 10ms tick in EXPERIENCE-AND-MOTION §4, for this one moment.
- **Reduced motion.** The still scene (card on the table, stamp in place, three hearts beside it), no vibration, the same hand-over.
- **No sound** in this change. The stamp sound is a separate change, held for the owner.

## 2026-11-05 — Withdraw, redesigned

- **Owner's approval, 5 Nov 2026.** A visual and copy decision, not a legal, regulatory or provider approval; no D-item in `docs/00-DECISIONS.md` changes, and nothing about fees, the ₦2,000 minimum, payouts, the ledger or the partner quote cache changes. Boards: `docs/design/redesign/boards/WithdrawRedesign.dc.html` and `ScreenAudit.dc.html`. Plan: `docs/superpowers/plans/2026-11-05-withdraw-and-audit.md` (PRs W1 and W2).
- **The dark instrument.** "Available" leads as a dark face (`--key-face-dark`, not purple) with editorial numerals and one lamp line for the state ("Ready to withdraw ₦X", from `withdrawableNow()`), the bank as a chip with Change. It carries no reassurance line.
- **One slip or one standing warning** replaces the three stacked notice boxes: no bank is a slip stamped "Needs a bank" (ink, not purple: a slip's purple stamp stays for a confirmed outcome); a pause is a standing warning. The recovery-email reminder shows on Home and Settings only.
- **Test mode is one pill in the header**, which opens its sentence ("No real money moves in test mode. The test bank pays straight away.").
- **"Too small." before pressing.** An amount under the minimum that isn't the whole balance gets the field's red edge and "Too small. The smallest withdrawal is ₦2,000, or your whole balance if it’s less." when the field is left or submitted. Nothing is sent and the request key is untouched.
- **The unconfirmed slip has no money words.** "We couldn’t confirm your withdrawal" (stamp "Not confirmed") and "This withdrawal may already be on its way" say nothing about money or the balance: the request may have arrived, and the key stays so the same amount again can't withdraw twice.
- **Ledger stamps and "Back in your balance: ₦X"** (W2) only on rows the API reports as `failed`. Proof: a payout's ledger debit is posted only when it is paid, and a failed payout is released and no longer reserved (`packages/database/src/operations/payouts.ts`, `balance.ts`).
- **The states plan's Task 12 (PR E, Withdraw) moved here**, to W1 and W2, with its money-line tests and key-keeping rules.

## 2026-11-06 — Share cards

- **Owner-approved board, 5 Nov 2026** (Share cards). A product and visual decision, not a regulatory approval; no D-item is affected.
- **The general card** keeps its words ("A little thanks / goes a long way." and "For the people who make a difference.") in the new materials: the paper ground (`--canvas`), the headline in DM Serif Display, and the purple key with the white heart. It is still prerendered and the same for everyone.
- **A card per person** for `/@handle` links, at `/people/<handle>/share-card`. It draws only what the public page shows: the display name, the public role, the handle and the cover's colour. Never the photo, phone, email, bio, links, tips, totals, balance or anything a supporter wrote.
- **No photo (owner default, Q7).** The face is the person's initials on the cover's deeper tone.
- **Colour (owner default, Q8).** A design with a colour uses that colour's base for the band and its tone for the face. A photo cover, a design without a colour, an animation without a colour, or no cover uses TipMe purple.
- **Missing, paused and moved pages get the general card**, with status 200, so the card says nothing the page does not. Their metadata keeps advertising the general card.
- **Fonts.** The cards are lettered in static TrueType copies of the two fonts already in the repo, because `next/og` cannot read WOFF2. DM Serif Display has no Ọ or Ẹ. A name (or its initials) with a letter DM Serif Display cannot draw is set wholly in Manrope Bold, which has them: `next/og` falls back word by word and loses the space after a fallback word, so mixing fonts would run words together.
- **The board file was not available to copy**; these rulings follow the plan's written design (`.superpowers/program/plans/2026-11-05-public-boards.md`, PR 2).

## 2026-11-06 — QR studio

- **Owner approval, 5 Nov 2026.** The QR studio board is approved; the two proposals it does not draw (three design groups, Manrope lettering) ship with the owner's default yes (public boards plan, Q12). A visual decision, not a regulatory or payment-partner approval; no D-item changes. The board file was not available to copy, so these rulings follow the plan's written design (`docs/superpowers/plans/2026-11-05-public-boards.md`, PR 4).
- **The code sits on paper.** The free card's canvas and a Pro design's plate sit in one `Surface material="paper"` panel (`.qr-studio__panel`), with a `CanvasText` edge in forced colours.
- **One place for the status line.** The studio's only `role="status"` line sits directly under the Upgrade panel's slot, before the style lists, at every width. One DOM order for every width (no CSS `order`), so reading order and focus order match, and a phone sees "… is a Pro design" next to the Upgrade link. It stays mounted, so screen readers keep listening to the same element.
- **Designs in three groups by the API's `kind`.** "Patterns" (`style`), "Cards" (`card`), "Photo" (`photo`), each in the API's order; an unknown `kind` from a newer API joins Patterns and an empty group is not drawn. Every radio keeps one `name`, so arrow keys still move through all designs across the groups.
- **The free card is lettered in Manrope.** `drawQrCard` uses the page's own `--font-manrope` family once `document.fonts.load` has it, else Arial as before. Only the browser-drawn Free card changes (studio, share image, print); Pro designs are server pictures and do not change. The code's modules, quiet zone and colours are unchanged, so it scans as before.

## 2026-11-06 — TipMe for businesses: the verified badge and the business header

- **Owner direction, 6 Nov 2026** (board `redesign/boards/Business.dc.html`). A product and visual decision, not a regulatory approval.
- **Badge copy.** "Verified business", with the line "TipMe checked this business's name, address and contact when it joined." ("when it joined" since 28 Dec 2026: places can be added or renamed later). It never says approved, licensed or regulated.
- **The business header is always above the people list** on a location page and a staff tip page (business initial, name, location, the verified line), so a sticker that leads somewhere else is easy to spot (QR-sticker fraud). It is never scrolled away on the list.

## 2026-11-06 — What's new in the dashboard (changelog plan)

- **Board `Changelog.dc.html`** (approved 5–6 Nov 2026) is on the canvas only, not in the repo. A product and visual decision, not a regulatory approval.
- **Desktop:** the dashboard gains a menu item, "What’s new", right before Settings (the fifth, or after Business and Work when those show), with the attention dot and " (new updates)" for screen readers while an update is unseen.
- **Phones:** the four-item tab bar stays, and a quiet "What's new" link sits in the dashboard bar beside the bell, with the same dot.
- **Home** gains one neutral `Slip` ("New in TipMe") after the username take-back banner, until it is opened or closed.
- **The empty page uses `EmptySlip`.** Never on public pages or the tip form.

## 2026-11-06 — Admin changelog (changelog PR 5)

- The empty list uses `EmptyWell` (the admin empty state), not `EmptySlip`.
- List rows show the state as plain bold text; the entry page uses `StateLine`.

## 2026-11-11 — Screen audit fixes: the receipt before it's paid, money pages, Settings, the slim footer (#191)

- **Owner's approval, 11 Nov 2026** of the withdraw-and-audit plan's R1, D1, S1 and X1 (`docs/superpowers/plans/2026-11-05-withdraw-and-audit.md`; boards `TipJourney`, `ScreenTips`, `ScreenTipReport`, `ScreenDashboard`, `ScreenSettings`, `ScreenAudit`). A visual decision, not a legal, regulatory or provider approval; no D-item changes. The plan's layout proposals are built with their defaults.
- **Receipt before it's paid (R1).** From 56rem the waiting, checking, declined and expired receipts are two columns: the live region (the same element in every state) beside the amount, reference and next steps. Declined and expired use the slip's paper and perforated edge. Declined gets a red "Not sent" stamp, `aria-hidden` and outside the live region; expired gets no stamp (no new word).
- **Money as the instrument (D1).** Tips: one paper card per day, hairlines between rows, amounts in DM Serif, a non-paid tip's state as a `Stamp`; from 64rem a sticky column holds the totals, the CSV and the controls. Tip detail: the receipt and the note (a quoted slip) side by side, the receipt centred when there is no note. Home: the side column is at least 18rem, the week's figure in DM Serif. The tabs-or-sidebar question stays with the owner (top tabs kept).
- **Settings (S1).** From 64rem the section list is the board's 232px and touches the content's hairline; forms are 32.5rem; the cover grid shows three across; the preview stands beside My page from 64rem (was 75rem). Settings stays one scrolling page.
- **A slim footer inside the recipient dashboard (X1).** The © line, the test-mode note and a "Legal" nav (Privacy, Terms). Public pages keep the full footer.
- **Missed visits.** While a payment notice shows, Home says "Your page was opened N times today, but nobody could tip you yet. It takes a few minutes to set up." (PR #31's wording). The count is distinct anonymous page visits for the Lagos day, rehearsal left out, no identities; GPC/DNT visits are never stored, and with analytics off nothing is shown. The owner's own visits are counted (open question).

## 2026-11-11 — Coming soon: the date follows the launch time (#192, public PR 3)

- **Owner's approval, 11 Nov 2026** (board `redesign/boards/ComingSoon.dc.html`; plan `docs/superpowers/plans/2026-11-05-public-boards.md`, PR 3). A product and visual decision, not a regulatory approval.
- **The date line follows the launch time.** It is written in Africa/Lagos from `PRODUCTION_LAUNCH_AT` (27 October as the fallback); the share card reads it per request.
- **The paper card is decorative** (`aria-hidden`, hidden on phones as the board draws it; Q11 default). The tiles are pressed keys in a recessed well, Seconds stays purple.
- **Every line of copy stays.** "TipMe opens at midnight in Lagos." is unchanged even though the date now follows the launch time (Q10, open for the owner).

## 2026-11-11 — QR print (#192, public PR 5)

- **Owner's approval, 11 Nov 2026** (board `redesign/boards/QrPrint.dc.html`). The four proposals ship with the owner's default yes (Q13): the link printed once on the Free card; the formats as keys with a paper picture each (`aria-hidden`); a dashed 0.3 mm cut line on the receipt slip and the lock screen; the pilot notice, paused-page notice and "Needs your attention" hidden on paper. A visual decision, not a regulatory approval.
- **The Print key stays purple, as the board draws it.** The plan's text said black (open for the owner).

## 2026-11-11 — The public tip form wears the Tipper's journey materials (#192, public PR 8 and 9)

- **Owner's approval, 11 Nov 2026** (board `redesign/boards/TipForm.dc.html`). A visual decision, not a regulatory approval; fees, the ₦2,000 minimum, the quote and checkout are unchanged.
- **Materials (PR 8).** The panel is paper, the heading DM Serif, the amount keys raised, the fields and checkboxes recessed (still native inputs), the drawer a ruled row with a chevron, the Tip key a 56px black key. Scoped to `.profile-composer`: the home demo form keeps its look, and the selected key's fill stays with `AmountChoice` (and make-it-yours' accent).
- **The minimum as a quiet hint (PR 9, Q1, built with the plan's default; needs the owner's yes).** The same words show as the Other field's hint (`tm-hint`, `aria-describedby`, no red edge, no alert) after 700 ms without typing. Not on blur, so the Tip key does not move while it is being clicked. Pressing Tip still shows the error and starts nothing.
- **One line under the Tip key in live mode (PR 9, Q2, built with the default; needs the owner's yes).** "You pay exactly this. You’ll confirm on our partner’s page." replaces the two lines, dropping "No account needed." Test mode keeps its two lines. Proof: the form starts nothing unless the quote matches the key's amount, and the provider event must match `payerTotalMinor` or nothing is booked (`packages/database/src/operations/provider-events.ts`).

## 2026-11-15 — Admin UI audit fixes: the OpsShell board's patterns (ops audit F1–F26)

- **Built from the approved admin boards** (`redesign/boards/OpsShell.dc.html`, `OpsPages.dc.html`; 2026-11-05 entry above). A visual decision, not a regulatory approval; no permission, staff action, audit or money change.
- **One page root.** Every `/ops` page sits in `.ops-page-body` (grid, `--space-6` gap; headings bring no margins). Email, Providers and the provider test no longer return bare fragments.
- **Metric tiles are recessed wells** (board `.tile`), two across on a phone. This replaces the 2026-10-25 line "metric tiles inherit the card materials".
- **Purple is never a state colour in the admin area.** Money issues use the danger state, Account the warning state, Info the recessed tag; a switch that is on shows a green lamp (`Lamp tone="green"`, `--state-success`). Saving, continuing and every reasoned action's final button are black; the button that opens a reason box is black only when it leads the card, otherwise secondary. The Approvals count and the funnel bars stay purple.
- **Switches are hairline rows in one paper**, the words on the left and the action on the right; Overview pairs pending approvals and staff activity on two papers, with the withdrawals switch as one row.
- **Tables on a phone** (Audit log, Usernames, Market) become stacked cards with the same fields, labelled from `data-label`.
- **Choices that aren't amounts** (announcement kinds, who sees a changelog entry) are plain radio rows with the brand accent; `.tm-choice` styles only its own key face (`> span`).
- **Pricing on Pages**: setting a page's fee, granting fee-free tips and allowing more username changes each open from a "…" button.
- **Not built (open):** the six-box code input (board Pattern 4) needs a decision on paste and autofill; plain-word status badges for raw codes (OpsPages board, marked proposed) need their wording.

## 2026-11-15 — Dashboard UI audit fixes (`fix/ui-audit-dashboard`)

- Applies existing rulings to screens that had drifted (audit of `/dashboard/**`, 15 Nov 2026). A visual decision, not a regulatory approval; nothing about payments, fees or the ledger changes.
- **One primary key in the dashboard.** Slice 3's "saving or continuing inside a card is black" now holds outside cards too, so a page never shows a black and a purple primary for the same role. Segmented controls keep their own selected state, and the QR print key stays purple (11 Nov).
- **The header leaves the dashboard alone.** Signed in, "Go to my dashboard" (and "Business") show on public pages only; inside `/dashboard/**` the dashboard bar already leads there and the page's own action is the one primary. This narrows the 6 Nov header change, which hid the link only on `/dashboard` itself.
- **Section titles outside a card** (Business, Work, Get help) use Home's editorial section title (DM Serif 1.75rem); a section's parts use quiet interface type, each opened by a hairline as in Settings.
- **Charts** use Home's neutral bars with only the latest (or the pointed-out) bar purple; the open period is filled, not a dashed box. Earnings' switches are the dashboard's segmented control (`filter-row`).
- **Tips with none yet** use `EmptySlip`, without the CSV, search and filters. A month recap that isn't found uses the neutral `Slip`, not the error tone.
- **Still open for the owner:** a one-row dashboard bar at 1440 (the tabs-or-sidebar question); page-shaped skeletons; replacing the remaining generic `Notice`s per StatesMap.

## 2026-11-16 — Admin money screens: Pro payments, taking back a tip, switches not built (`feat/ops-pro-refunds-reverse`)

- Screens for actions the API already had and the owner already decided (Pro refunds, 9 and 11 Nov 2026; `tip.reverse`, Q7, and the fee rules of 14 Nov 2026). Built from the OpsShell board's patterns (2026-11-15 entry above). A visual and wording decision, not a regulatory approval; no permission, fee, ledger or money rule changes.
- **Pro payments** sit on the admin page view for staff with `payments.repair`, as a Pattern 1b table (stacked cards on a phone): paid, month, method, amount, status, refund. A paid month's badge is the success state, a refunded one recessed; never purple. A card month gets a quiet "Refund…" in its row; it opens, under the table, the words of what happens (the full amount back on the card, TipMe pays the card fee, the month ends when our payment partner confirms) and the reason box with a black "Ask for the refund". With the `pro_refunds` switch off, the history still shows with a neutral notice "Pro refunds aren’t switched on" and no button; a month that can’t be refunded shows the server’s own reason under its refund state. No Pro payments: `EmptyWell`.
- **Take back this tip** is its own section on an open refund-or-chargeback issue for staff with `payments.repair`. The words come first (who gives back what, TipMe keeps its fee on a refund and bears it on a chargeback, a balance can go below zero, nothing moves at our payment partner, once per refund or chargeback), then a secondary "Take back this tip…" opening the amount (fixed for a paid refund, typed for a chargeback), the dashboard check, the reason and a black "Take back the tip". A refund not yet paid, failed, or naming no refund or dispute shows only why.
- **Switches with nothing built** (`team_tips`, `business_owners`) stay in the list with a recessed "Not built yet" tag and the line "Nothing is built behind this switch yet, so it can’t be turned on." in place of the action.

## 2026-11-16 — Studio pages use the standard tip panel and phone Tip bar (`feat/studio-sticky-tip-bar`)

Owner, 16 Nov 2026. A published Page Studio page (`/@username`) shows TipMe's tip block exactly as the
standard page does: the rail carries the standard panel's class (`profile-composer`), so the paper
card, DM Serif "Tip <name>" heading, raised keys and recessed fields apply at every width, and on a
phone (≤860px, ≥30rem tall, `:has()` supported) the form's Tip button is the same fixed Tip bar, with
the same rules (steps aside while a typing field has focus, scroll padding sized to the bar, problems
brought into view above it). No Studio colours reach the panel or the bar; `studio.css` only places the
rail in the frame (in the flow on phones and tablets, sticky beside the rows from 1024px, scrolling
with the page when taller than the window). The standard page is unchanged. The dev Studio lab shows
the bar too, without the public page's bottom padding.

## 2026-11-16 — The last tinted `Notice`s move to the state patterns (`refactor/notice-to-design-law`)

- Finishes the states plan's migration (`docs/superpowers/plans/2026-11-05-states.md`, PRs D, F, G and Task 18 for `Notice`) for the 136 `Notice`s left in the dashboard, settings, account and `/ops`, and resolves the 2026-11-15 "replacing the remaining generic `Notice`s per StatesMap" item. A visual decision, not a regulatory approval; no words, API, permission or money rule change.
- **Rules applied:** a success is a `Slip tone="done"`, a neutral note a neutral `Slip`, an error at an action an error `Slip`; "Waiting for a second person" is a `waiting` slip. Every `/ops` slip is `dense`. A condition people must know about that isn't a failed action (the StatesMap "standing warning" rows, plus "Listed for live checkout" and "Announcement email isn’t set up") is a `StandingWarning`, so it is announced politely (status), no longer as an alert.
- **A read that failed** keeps its words and gains Try again: `LoadFailed` (now with `dense` for `/ops`) where the screen has a reader to call (Campaigns, a business's balance, Switches, Announcements, Prices, Approvals ×2, Roles, Visibility); a Try again that already sat under the box moves onto the slip. The rest keep their words and their own way out (a link, the issues list's 30-second retry, a filter change or a page refresh): their state code has no reader that also clears the error, so a key there would be a change of behaviour.
- **No stamps were added**: the board's proposed stamps ("On hold", "Done alone") are new words, which this change does not introduce.
- `Notice`, `.tm-notice` and its styles are deleted; `states-migration.test.mjs` now fails on a `Notice` anywhere in `apps/web/src`.

## 2026-11-17 — Money in Inter, Inter as the backup letters, darker hint (`fix/inter-fallback-money`)

- The owner approved three fixes after fontTools showed the shipped faces lack letters Nigerian names and money need: DM Serif Display has no ₦, ẹ ọ ṣ, combining dot below (U+0323) or ɓ ɗ ƙ ƴ; Manrope has no ₦, ṣ, U+0323 or ɓ ɗ ƙ ƴ; Nunito (Studio) has no ƙ. The browser drew those from a system font, so a name mixed fonts letter by letter. A visual decision, not a regulatory approval.
- **Money is Inter with tabular figures.** Every amount a page shows is `<Money>` (`components/money.tsx`) or carries the `money` class (`packages/ui` `.money`: `--font-money`, `--numeric-variant`); this supersedes "amounts in DM Serif" (D1, Money as the instrument). Inputs that take an amount carry the class too. Amounts inside sentences assembled as strings (notices, chart tooltips) keep the interface face; their ₦ comes from Inter through the backup. Emails: the tip slab amount and stat figures use `Inter, <system sans>` with tabular figures (emails load no fonts).
- **Inter is the backup straight after each face** (`--font-manrope`, `--font-dm-serif`, every Studio stack), declared with `unicode-range: U+20A6, U+0300-036F, U+0180-024F, U+0250-02AF, U+1E00-1EFF` so a page whose text has none of these never downloads it. It sits before next/font's metric fallback, which is `local(Arial)` with no range and would otherwise draw the missing letters. Neither Inter face is preloaded; both share one file.
- **Hint text `--text-tertiary` is #6e6a63** (4.59:1 on a recessed field such as the custom amount, 4.80:1 on the canvas; #77736b was 4.03:1 and 4.21:1). Every surface it sits on is at least 4.5:1 (`money-font.test.mjs`). `--border-control` keeps #77736b (a non-text edge).

## 2026-12-09 — Homepage redesign (`HomepageV2`) and flat, springy buttons

The owner supplied a new homepage design (`docs/design/redesign/boards/HomepageV2.dc.html`, a copy of the
export in `Homepage-html/`) and, with it, a new feel for every button. A visual decision, not a regulatory
approval (`docs/00-DECISIONS.md`). Built in `app/page.tsx`, `components/home/` and `app/home.css`; the shared
button is `packages/ui`.

**What the redesign replaces.** `ScreenHome` stays as history. It supersedes three owner rulings of 3 Nov 2026:
the capitalised headline ("Let People Celebrate You…") is now "Let people celebrate you for the things you
_do._"; the lede "Your personalized link and QR code to receive global payments (USD, EUR, GBP, NGN,
Stablecoins)" is now the pill "Receive tips in USD, EUR, GBP, NGN & stablecoins" and a new sentence; and the three
example cards (carousel, flip, postcards, ₦5,000 start) are now four draggable cards (Tobi, Zainab, a tip
note, a QR) that float, bounce and beat. The easter egg of the postcards is gone with them.

**Kept, as the brief required.** The logo (`Brand`, two CSS masks over `public/brand`), the header and the footer
are untouched, so the design's nav labels (Pricing, For businesses) are not in the header: it keeps How it works,
Who it's for and Pro. DM Serif Display and Manrope load as before. Every route and the claim flow work as
before; the claim field's live check and its markup are unchanged.

**Where the build departs from the export, and why.**

- **The handle rule wins over the export's input rule.** The field drops everything but lowercase letters, digits
  and underscores as they type. The export also kept ".", which the handle rule (`/^[a-z0-9_]{3,30}$/`) refuses.
- **Amounts are in Inter** (`.money`), as the 17 Nov ruling says, including the business mock's ₦184,000 that the
  export draws in the serif.
- **Italic accent words are the browser's slant.** The repository ships one DM Serif Display style; a true
  italic is a new font file and needs the owner's approval.
- **The built-for rows** hold the list four times (the export's two copies leave a gap on a screen wider than
  about 1,650px), take 80 s, and give both halves the same colours (the export's drifted by a copy and would jump at
  the seam). Duplicates are `aria-hidden`; the rows pause on hover and off screen. Reduced motion wraps them still.
- **Contrast.** The export's hint grey (#8a867e, 3.4:1) is #5d5a54, and its lilac on the Pro card is the brand's
  soft lilac (4.9:1, was 4.2). Small text is 13px and the quiet weight, as the repo requires.
- **The notification card sits 30px lower** (the note wraps to three lines and covered Zainab's Tip). The hero's hint
  and Reset sit under the cards on a phone, and every control stays 44px after the cluster is scaled to fit.
- **The pricing cards float** at the hero cards' 5s rhythm, 5px high, offset from each other (`translate`, so the
  hover lift still works); nothing else on the page loops except the hero and the rows.
- **Words kept from before:** the payment-mode notice under the promises ("Payments are in test mode…"), the business
  line only while business sign-up is on, and the business button goes to `/for-businesses` (not sign-up) while it is off.
- **`@utee` is reserved** (`RESERVED_HANDLES`) because the sample note prints `usetipme.xyz/@utee`
  (`example-handles.test.mjs` demands every printed example be unclaimable). If the owner wants the real @utee
  page, staff can release it.
- **Entrance animations** are CSS-only (22px rise, 0.8s, staggered 80ms), so they run without JavaScript; the
  home's CSS now loads only on `/` (`app/home.css`), and about 1,300 lines of the old home styles left `globals.css`.

**Placeholders and words the owner still has to approve** (marked `PLACEHOLDER` in the code): utee's photo (a
lettered circle stands in), the business mock's data (Lekki branch, ₦184,000, 42 tips · 11 notes, Chioma, Musa, Efe and
their amounts), the three sample tip notes, "Ready in a minute", "Tips reach the staff on shift", and the "If you're
tipping" steps. That last set no longer says the supporter confirms on the payment partner's page, and promises a note back.

**Buttons.** One flat style from tokens (`--btn-*` in `tokens.css`): solid fills, no gradient, bevel or glossy
edge; hover rises 2px with the deeper colour and a soft shadow, a press goes in at once (scale .97, no
shadow, 90ms) and the release springs (260ms); only a real pointer hovers (`@media (hover: hover)`); reduced motion
keeps the colour changes and drops the movement. Variants: `primary` purple, `continue` ink, `secondary`, `outline`,
`inverse` (for dark grounds) and `quiet` (ghost); sizes `sm` 40, `md` 48, `lg` 60 (an invisible hit area keeps `sm` at
44px). `aria-busy` shows a spinner and keeps the width; a busy or `aria-disabled` button or link takes no click.
`data-material` is no longer put on buttons. Where a context made the primary key black (inside cards, the dashboard,
sign-in, the Tip form, the phone menu), it still is, now through the ink variables and with the same flat look.
Not changed: the amount keys (`.tm-choice`, `.withdraw__key`), the lever's thumb, `tm-surface--*`, the Pro badge and
the Studio styles' own themes, which are controls or surfaces rather than buttons. `--shadow-raised-continue` and
`-pressed` stay defined only because Studio Classic and Giving still map them. The claim button's one-off lift and
glow when a name is free is removed (a button never moves or pulses on its own); it still turns purple.

## 2026-12-09 — For individuals joins the marketing design system

`/for-creators` is rebuilt in the homepage's design system. The system's foundation (colours, editorial
type, page width, focus ring, entrance) moved out of `home.css` into `app/marketing-v2.css`. A page opts in
with `v2-page` on its `<main>` and imports the sheet; nothing loads it globally. The page's words are
unchanged; only the look and the order of the parts changed.

- **Hero:** the kicker "For individuals", the title with _tip you._ in the purple italic, the lede, one ink
  "Claim your username" and three ticks taken from the facts the homepage already states (free to start, no
  account needed to tip, withdraw to your bank). The "Where you meet people" demo sits on the homepage's
  purple panel. It is the same demo (switch, scenes, example Tip and tray), now flat: no raised surface, and
  its switch is the homepage's segmented look.
- **Where it fits:** the board's two paragraphs are now four numbered cards, one per place (work with people,
  stream, post, milestone), with the same sentences. The last card is dark, as on the homepage.
- **Call to action:** "Your name, _your page._" and the fee sentence (live rate, withdrawal minimum and partner
  fee, unchanged) on the homepage's black band, with the purple button.
- The old individuals and demo rules (about 350 lines) left `globals.css`, with their unused copies in
  `ops.css` and `dashboard.css`. `.creators-title` and `.creators-lede` stay because `/for-businesses` still uses them.
- **The demo's Tip bounces** (owner, 9 Dec 2026), on the hero QR's 2.8s rhythm. It is the one button allowed to
  move on its own: it holds still while pointed at or focused, and under reduced motion. Busy buttons stay focusable
  (`aria-busy`, never `disabled`), as the states rules require.

## 2026-12-09 — For businesses joins the marketing design system

`/for-businesses` is rebuilt on `marketing-v2.css` (with `app/for-businesses/business.css`). Which version shows
still follows the release flags per request: businesses on shows the open page and the product sections; off shows
the coming-soon interest form (its words unchanged) beside the same demo, and nothing else. The open hero keeps
"Let your customers tip your team." and the single "Create your business" link (the business path of sign-up, or the
dashboard's form); the page still states no money, price, date or approval word (`marketing.spec.ts`).

Every claim is something the product does today (the business spec of 6 Nov and the dashboard's Business sections):
one code per location that stays when the team changes, the business header with its verified line above the people,
people on shift first, invites by email, one-time link or username, staff joining with their own account, tips in the
person's own balance unless they agree to a share, counts and kind words by person, location and week without what
each person earned, positive tags only with reported notes hidden, the share options from `SHARE_OPTIONS_BPS` with
the 50% cap and `SHARE_NOTICE_DAYS`. Team tips and table cards are not built, so they are not mentioned.

Interactive parts (examples only, nothing sent): a phone to press through (pick a person, tip, tap kind words from
`BUSINESS_NOTE_TAGS`, thank-you; focus follows each screen), role tabs (customers, team, you), the share options with
a live bar and sentence, and On today switches that list people on shift first. The phone floats and holds still when
pointed at or focused; the location code bounces; the dashboard tiles rise and the bars grow as they scroll into view
(scroll-driven animation where supported). Reduced motion stops all of it. The sample business (Ada's Kitchen, Lekki),
the people, the week's counts and the note are placeholders for the owner to approve.

The old `.business-hero`, `.business-card` and `.creators-title`/`-lede` rules left `globals.css` and their unused
copies left `ops.css` and `dashboard.css`.

- **Smooth tabs and On today** (owner, 10 Dec 2026: the cards changed too abruptly). One shared tabs component
  (`components/marketing/v2-tabs.tsx`, styles in `marketing-v2.css`) for the homepage and businesses: a purple pill
  slides to the chosen tab, the panels sit stacked and cross-fade (the section keeps its height, the hidden panels are
  inert), and the cards rise one after another. On today's rows glide to their new places (FLIP). Reduced motion keeps
  a quick fade and no movement.
- **The share widget, redone** (owner, 10 Dec 2026: the first look was not liked). One card: the person and a status pill
  (waiting, agreed, no share), a two-part split in the serif whose widths follow the proposal (the business's part keeps
  a readable minimum, smaller on a phone so 70/30 still reads as 70/30), a native slider with the five options under
  their stops, and "Chioma accepts" so the rule that nothing changes until the person accepts can be tried.

## 2026-12-10 — Pro joins the marketing design system

`/pro` is rebuilt on `marketing-v2.css` (with `app/pro/pro.css`). The words, the Free list, the FAQ and the offer's
behaviour (`ProOffer`: the price read from the server, Get Pro only while buying is on, Ask for Pro otherwise, the
phone's foot key) are unchanged; only the look changed. The hero puts the live rates side by side (Free to Pro, read
from the setting) and the offer on the purple panel, with three real features drifting around it. A new "Flip the
switch" section shows one example page (Zainab, a reserved example person) on Free and on Pro, changing only what the
lists say: the Pro badge, a cover on a slow loop instead of once, 8 link slots with one featured instead of 3, and her
own amounts instead of the standard ones. What Pro adds is four cards (Personalise in purple, Support in ink across the
foot); Free is a lilac panel; the answers open smoothly where the browser can animate a height (`::details-content`).
The old `.pro-sell`, `.pro-offer` and `.pro-foot` rules left `globals.css`, `ops.css` and `dashboard.css`.

## 2026-12-10 — Business sign-up gets a live preview

`/sign-up?for=business` (owner, 10 Dec 2026: "too basic") keeps its four steps and every word of the form, on top of
the shared `V2AuthStage` work already on the branch (sign-in uses it as is). The business path now has its own stage
(`app/sign-up/business-stage.tsx` and `.css`): the steps in one card on the left, with a heading on the email step and
a logo tile with a preview in place of the bare file input; on the right a sticky purple panel with the page customers
will see, building as the form is filled in (logo or initial, name, first location, the address as chips, the
location's QR card), marked "Waiting for TipMe's check" (it is not verified yet), and what happens after sending
(you send it, TipMe checks name, address and contact, codes go live). The address is drawn as chips so the form's own
hint stays the one place it is written. The six code boxes are flat with one soft ring on the current box; the
design system's focus ring is off on the code field's hidden input, so it no longer draws a second box (sign-in too).

- **Plain sign-up joins it** (owner, 10 Dec 2026: "the card design is basic"). `/sign-up` (the question and the
  "Get tipped" steps) now uses `V2AuthStage`, like sign-in. "What brings you to TipMe?" is two choice cards: an icon,
  the same title and line, three short chips of what each path gives (words the site already uses), and a picked state
  (purple edge, lilac fill, a check badge). The real radio is an invisible layer over each card, so keyboard, screen
  readers and the tests (`check()` on the radio) work as before. On a wide screen a small picture under the promises
  shows a personal page and a business page; picking one brings it forward. In one column there is no picture, so the
  form follows the words. The question, the choices' words, the error and Continue are unchanged.

## 2026-12-10 — Home's hero, simplified to the live one

The owner shared the live hero as the look to keep ("much simpler than what we have"), with the new flat buttons, and
asked for the cards to bounce. A visual decision, not a regulatory approval. Built in `app/page.tsx`,
`components/home/hero-cards.tsx` and `app/home.css`; the sections below the hero are unchanged.

- **The copy is the live hero's.** The headline without the slanted "do."; the lede "Your personalized link and QR
  code to receive global payments (USD, EUR, GBP, NGN, Stablecoins), so people can tip you in a few taps. They don't
  need an account."; then the claim field, "Free to start." with the payment mode's notice, and the business line
  "Signing up a business? Get one QR code for each place, and tips reach your staff. Start with your business →".
  Gone: the "New" pill, the three ticks (so the "Ready in a minute" placeholder is gone too).
- **The cards.** Three example pages fanned out and the QR, with no purple panel: Ada Okafor (sunburst cover) to the
  left, Zainab in front (her sunlit-wall cover, Pro, ₦100k / ₦500k / ₦1M), Tobi (waveform cover) to the right, the QR
  tucked under them at the right. Ada's and Tobi's cards show the standard Free amounts (₦2,000, ₦5,000, ₦10,000) and
  are drawings, hidden from assistive technology. Only Zainab's card takes a press, as before: amounts choose, Tip
  shows "Tip sent" for two seconds and makes no request. Gone: dragging, Reset, the tip-note card and its sample notes.
- **The bounce.** Each card hops (14px, a 5px second hop, then a rest) on a 3.9 s loop, each on its own beat, moving
  `transform` only and still under `prefers-reduced-motion: reduce`.
- **Phones.** The drawing is 400px wide there (580px on a wide screen), so Zainab's card stays large with the side
  cards' edges showing behind it; it scales to the column and Zainab's buttons keep 44px on screen.

## 2026-12-10 — For businesses: the customer demo, simplified

The owner asked for the hero's right-hand demo to be simpler while keeping it interactive ("we also need simplicity").
A visual decision, not a regulatory approval. Built in `components/business-marketing/customer-demo.tsx`,
`app/for-businesses/page.tsx` and `business.css`.

- **One plain card, no panel.** The purple panel and its waves, the phone frame and notch, and the Pick / Tip / Note /
  Done bar are gone. The card keeps the business header above the people (Ada's Kitchen, Lekki, Verified), as the
  QR-sticker ruling of 6 Nov requires.
- **The people are one list of rows** (a face, name and role, a chevron), those on shift first and marked "On shift"
  with a purple dot (the marketing palette has no green). Amaka is dropped to keep the list short; the "On shift" and
  "Everyone else" headings are gone with the split.
- **Still pressable end to end:** a person, "Tip …", the kind-word tags, Send or Skip, the thank-you and Start again,
  with focus moving to each screen's heading. Nothing is paid or sent.
- **Motion:** the card and the "One code per location" tile bounce with Home's hop (12px, a 4px second hop, a rest),
  the tile on its own beat; the card is still while pointed at or focused, and both are still under reduced motion.
  The tile sits under the card's lower right corner, below its buttons, on every screen of the demo.

## 2026-12-10 — Business sign-up: the preview, simplified

As with For businesses' demo the same day ("we also need simplicity"), the business sign-up's right-hand preview loses
its purple panel, waves and phone frame. A visual decision, not a regulatory approval. Built in
`app/sign-up/business-stage.tsx` and `.css`; the form, its steps and every word are unchanged.

- **What stays:** the "What your customers will see" label (now lilac on the page), the preview filling in as the form
  does (logo or initial, name, location, the address chips, "Waiting for TipMe's check", the empty team), the
  location's code (now under the card's lower right corner, clear of every line), and the three things that happen
  after sending, now a plain numbered list whose first number turns purple on the last step.
- **Motion:** the card and the code bounce with Home's hop, each on its own beat, and are still under reduced motion.
  The empty name and location no longer fade in and out: at their faintest they fell to 3.78:1 against the card
  (axe, with motion on). The empty team tiles, which hold no words, still breathe.

## 2026-12-10 — Business sign-up: the preview removed

Later the same day the owner removed the business sign-up's right-hand preview altogether ("just remove that right
container"), after first asking for its empty placeholders and address chips to go. A visual decision, not a regulatory
approval. `/sign-up?for=business` is now one centred column, 40rem wide: the kicker, "Your business, on TipMe.", the
lede, the steps in one card and the promises. The form, its steps and every word are unchanged. With it went the
"What your customers will see" card, the location code tile, the three after-sending steps, and the form's `onDraft`
hand-off (`business-steps.tsx`) that fed the preview; the logo tile keeps its own preview of the chosen file.

## 2026-12-10 — Business sign-up: the customer demo on the right

Later again the owner asked for a right-hand side to come back, because one centred column stood apart from sign-in and
the other sign-up pages (words and form on the left, a picture on the right), "but this time something that works". A
visual decision, not a regulatory approval. `/sign-up?for=business` is two columns from 64rem: the kicker, title, lede,
the steps' card and the promises on the left; on the right, "What your customers see. Try it." over /for-businesses'
own customer demo (the made-up Ada's Kitchen, Lekki: pick a person, tip, add a kind word) with the location's code
tucked under it, both bouncing. It is full of real example content and every press works; nothing in it follows the
form, so there are no empty slots. Below 64rem it sits under the promises. The demo and its code are now one component
(`components/business-marketing/business-visual.tsx`) and one stylesheet (`customer-demo.css`, moved out of
`business.css`), loaded by both pages' marketing sheets; /for-businesses looks the same.
The owner then found the demo too small for its column ("the card is not taking up enough space"): beside the form,
from 64rem, it is 32rem wide (23rem on /for-businesses), with roomier rows and padding and a larger code tile kept
inside the column. Phones and /for-businesses are unchanged.

## 2026-12-10 — Pro: the hero shows Pro pages, in phones

The owner wants /pro's hero to show what a page on Pro looks like, after mobile sketches sent to them (made with an
image tool; their names and photos are not used). A visual decision, not a regulatory approval. The hero's right side is
now three example pages in phones, fanned and bouncing like Home's cards (`components/marketing/pro-phones.tsx`): Zainab
in front, Ada and Tobi behind, TipMe's own example people with their photos and covers. Each shows only what the Pro list
says Pro adds: the Pro badge, a cover, link keys with one featured link (the site's own featured words, from
`social-links.ts`) and others below, and the person's own amounts. No address is printed. Zainab's amounts choose and
her Tip key shows a pretend "Tip sent"; the side phones are drawings, hidden from assistive technology. The words and
the Free/Pro rates on the left are unchanged.
The price moved out of the hero to a section right under it ("The price · One plan, one price."), the same offer on the
same purple panel with its three feature chips; "See the price" at the foot leads there. On a phone the offer's foot key
now waits until the price has been scrolled past (it used to show whenever the price was off screen, which with the
price below the fold would have been at once).

## 2026-12-25 — The email maker, part 1, and the Christmas email

The owner asked for a general way to design emails in Ops, not a fixed thank-you type, and approved the second Christmas
email and the part 1 design (`docs/superpowers/specs/2026-12-25-email-maker-design.md`). Not a regulatory approval.

1. **An email like Christmas goes to every account with a confirmed email.** This replaces, for the new kind "For
   everyone", the ruling of 14 Nov that such mail is opt-in. News stays opt-in and is for offers and promotions.
2. **It can still be turned off:** "Greetings, tips and updates from TipMe" in Settings, on until the person turns it off,
   and one click in the email. Claude's proposal, in the approved design.
3. **Designed templates** (Greeting, Tips and hacks) beside the plain letter, always in the poster look. The heart from the
   redesign appears to users here first. The picture of the new Home says "Coming in 2027" and shows no amounts.
4. **Everyone's sign-up number** counts every account ever made, deleted ones too, because the email says the number is
   theirs to keep.
5. **Promises the email makes:** the redesign comes in 2027, and someone reads the replies and picks the heart's name.

## 2026-12-24 — The redesigned dashboard: its own switch and frame

The owner approved the first batch of the redesigned dashboard on a review board (Home, a tip arriving, Tips, One tip
and Withdraw) and asked for the new screens to sit behind a new switch. A visual decision, not a regulatory approval.
`dashboard_redesign` is separate from `dashboard_poster`; off, nothing changes. The frame is one black, white and purple
system with three looks (purple by default, light, dark): black surfaces are for reading, white ones for changing
something, lilac for what people wrote. The menu is on top on a computer and at the bottom on a phone, with every other
page under the account button (More on a phone). Text is never smaller than 13px, every control is at least 44px, and a
control on the purple ground gets darker when pressed, never lighter, so its white words keep 4.5 to 1. The bell and the
sheets are today's own components in the new colours. The landing page is not part of this. The dashboard colour choice
sits in the More sheet until Settings is rebuilt, which is a later batch.

## 2026-12-24 — The redesigned Tips and One tip

Built from the approved board. Tips are grouped by date, each group with what was kept; a row shows what the person keeps,
and only a tip that is not simply paid carries a tag, in words. One tip is a sheet: who and how much, the note on lilac,
the figures, how far the money got, then what can be done with the note. Hiding a note asks first, because it can't be
undone yet. The board's "confirmed by our payment partner" became a "Checked" step, so no partner is mentioned. Where the
real data can't back the drawing, the screen says less: the button for new tips names no number, and a group that may go
on past what is loaded shows no total.

## 2026-12-24 — The redesigned Withdraw and its PIN

The owner approved Withdraw and the withdrawal PIN on the review board (24 Dec 2026).

- One screen: the amount, opening on everything, then one sheet to check. With the PIN on, that sheet asks for it.
- The first PIN is set where the amount would be, with a code by email. A replaced PIN makes withdrawals wait 24 hours, and "Forgot PIN" says so before anything is sent.
- The PIN is never shown as typed, and password managers are asked not to save it.
- The hold circle, the coins and the landing toast are gone from this version. The older screens keep theirs.

## 2026-12-24 — The redesigned Home

Built from the approved board: the balance with one line under it, at most one notice, the jobs that matter, the newest
note, earlier tips and the week. Withdraw and adding a bank happen over Home in a sheet, with the same steps as the
Withdraw page, so there is one set of money rules and words. When several notices apply, the most serious is on top and
the rest wait under "For your account". A page nobody can tip on is asked to go live, never to share its link.

## 2026-12-24 — A tip arriving, without interrupting

The owner's note on the board: a tip must not take over while someone is using the app. The full moment plays by itself
only on Home, with nothing open and nothing touched for five seconds. Anywhere else it is one line at the top (the bottom
corner on a computer) for ten seconds, with "See it"; over an open sheet the line has no button until the sheet is
closed. Tips that came while the person was away are told together. Hiding tip details in pop-ups now hides the amount
as well as the name and note. There is one sound, for a new tip in a background tab.

## 2026-12-24 — The redesigned Earnings, and where the heart may appear

The owner approved the second batch of the board. Earnings reads top to bottom: what was kept over a range and its
chart, four figures, then one week, month or year beside where tips came from. The fee is shown as the share really
taken, not a fixed rate. While amounts are hidden the bars lie flat, since their heights would give the amounts away.
Free sees its all-time total, the same figures and sources, and an example chart marked as one.

The heart's faces (glad, puzzled, busy, sorry) may be used wherever something is being made, is missing or fails, but
never on a failed payment or withdrawal, where a cute face could look careless.

## 2026-12-24 — A week and a month, and the heart that counts

Approved on the review board. The heart counts the thank-yous one by one up to five and climbs quickly past that, then
waits to be tapped for another note. With no tips it looks puzzled, never glad. The picture a person shares is square and
holds only the heart, the count and their link: a name, a note or an amount is never handed to the code that draws it, so
the "Show my total" switch is gone.

## 2026-12-24 — The redesigned Campaigns

Approved on the review board. One table of places, the page's own link first. A place with 1 or 2 tips says "Fewer than
3" and "Not shown" and never tells more. With no room left, New campaign still opens and says why, so the button is never
a dead end; only a Free page is pointed to Pro.

## 2026-12-24 — My QR: one square card everywhere

Approved on the review board. The card, its frame, every design's tile and the saved picture are square. In the dark look
the card turns black until a person picks a colour; the code itself stays dark on white in every look, because some phones
can't read one with its colours swapped. While a design draws the heart is busy with it, and when it fails the heart looks
sorry and offers another try. A Free page sees a Pro design as a preview with no way to save or print it.

## 2026-12-24 — One campaign, redesigned

Approved on the review board. Results open first; its page and its QR code are a tap away, and words typed on its page are
kept while another part shows. Stopping asks first, because it can't be undone. The QR code is My QR's card in the look
saved there, so there is one place to change it. A place, or a week, with 1 or 2 tips never tells its count.

## 2026-12-24 — The redesigned Print

Approved on the review board. Choose a shape, see it, print it: three shapes for a free style, nine for a Pro design. Each
prints alone on one page of its own size. Paper stays white in the dark look unless a card colour was picked. The style is
changed in My QR only. A design that hasn't drawn, or one that lost Pro, can't be printed.

## 2026-12-24 — The redesigned Pro page

Approved on the review board. The price, what is kept of the same tip on each plan, and the tips a month from which Pro
pays for itself, all worked out from the live price and fees. Paying opens a sheet; from the balance it asks for the
withdrawal PIN. The glad heart welcomes a person only once the server says the payment is in, and no heart is ever shown on
a payment that failed. No line says where the payment happens: the owner found it obvious.

## 2026-12-24 — The redesigned Settings

Approved on the review board. Eight parts, and each setting in one place. A phone opens a list that says what is set now; a
computer keeps the list beside the part. Small jobs (name, links, tip amounts, username, photo, emails) open in a sheet.
Notification choices save as they are tapped; words are saved with a button. The thank-you is edited only here, and the
cover only in Design my page while that is on. What a page looks like is Design my page's to show, so the preview here says
what the page says, not its style. The example tip in the plan comparison is ₦10,000, because ₦5,000 is also a Pro price.

## 2026-12-24 — Design my page, redesigned

Approved on the review board. Look, Cover, Blocks and Check beside a live preview; on a phone the preview comes first. The
preview is only a picture: words are typed in one place, Settings, and nothing is typed on the page itself. Undo, Discard
and Publish stay together, and Publish waits until something changed. A block opens in a sheet over a copy, so it reaches
the page whole or not at all. The glad heart shows once the server says the design is live. TipMe's own covers wait
for Publish like everything else (owner, 24 December); a draft cover may now be one of them. Today's editors still save one
at once, and the last one chosen wins. A cover published after Pro ended is kept as any choice is through a lapse.

## 2026-12-24 — The redesigned dashboard, batch 4

Approved on the review board. The account menu, notifications, Referrals, the lost pages, Help, What's new, Work, Business,
Create your business, Print your codes, the pages a customer sees at a business, and Developers. The owner's answers:
long names in the account menu end in dots; a notification that opens something has a small arrow, not the words "Opens
Settings"; sound and light or dark are set only in Settings; Business has eight parts. The heart may show that nothing is
new, that a business was sent to TipMe, and that a place isn't taking tips, never on a failed payment or withdrawal. The
same withdrawal PIN covers business and app withdrawals. When Business Pro ends everyone stays on the team, and the owner
picks who Business Free lets take tips; a customer reads only that the person isn't taking tips there right now.

## 2026-12-27 — The website's other pages, the tip card and the admin

The owner asked for everything not redesigned yet to be built and drawn, then kept for review: "adapt them to use the
landing page style" for the website's pages, "the dashboard style" for the ones in the dashboard. Built without a board
first, on that request only; nothing is merged or switched on until the owner has looked.

- **Pro, For creators, For businesses, Careers, a role, Privacy and Terms** take Home's own sheets, menu, footer and
  moments, behind `public_redesign`. Home itself is unchanged. Facts, prices and rules are today's; the legal words are
  word for word today's.
- **The tip card on other people's websites** takes the redesigned tip page's lilac tray, behind the same switch. The
  button and badge stay as they are. It is never taller than the 330px frame people have already pasted.
- **The admin** takes the redesigned dashboard's frame, cards and sheets, behind its own switch, `ops_redesign`. Every page
  and action is today's. Nothing is held any more: a press opens "Are you sure?" or the sheet that asks why. A second
  person, a fresh code and a written reason are asked exactly where they are today. Light only, as today's admin is.
- **Careers:** the Business Relationship Manager role is filled (owner, 27 Dec: the interviews were done and people have
  joined). `filled: yes` in a role's file takes away the way to apply and says the interviews are done, in both looks.

## 2026-12-27 — What a refund gives back, said before paying

The owner approved the drawing (review board, batch 16) and said to build it. A copy decision; refunds themselves are unchanged.

1. By card, on TipMe's own payment page: "If this tip is refunded, you get back ₦4,750. TipMe keeps its ₦250 fee." An app's own fee: ", and Lagos Creators keep theirs". Nothing when no fee is taken.
2. **No line about refunds on bank transfer**, on any page.
3. Before the payment partner's own page, the person presses "Go there and pay" instead of being taken there.
4. On a tip page whose tips aren't paid on TipMe's own page: "If it’s refunded, TipMe keeps its 5% fee.", at the page's real rate.

## 2026-12-27 — An invite link asks before it is remembered

The owner approved the drawing (review board, batch 16) and said to build it. A design decision, not a legal approval; D-07 stays open.

1. "You opened someone’s invite link. Can we remember it, so they get the credit if you join?", what Yes saves and that No saves nothing, then **Yes, remember it** and **No, don’t**, which look alike. Either one goes on.
2. The same for every code, so the page never says whether one is real.
3. A browser that holds one can remove it. On the Privacy page until there is a Cookies page.

## 2026-12-28 — Approve your own switch where you asked for it, on staging

The owner asked for it. On Switches, under a change you asked for: "This is staging, so you can approve it yourself. The live site won’t let you.", then **Approve it myself**. The redesigned admin asks "Are you sure?" first, as it does in Approvals. Production is unchanged: two people.
