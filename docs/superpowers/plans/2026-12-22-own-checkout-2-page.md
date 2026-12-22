# Own checkout, step 2: the page

**Goal:** `/pay/<tipId>`, TipMe's own payment page, built from the approved board PY1 to PY5, behind the switch `own_checkout` (off).

**Spec:** docs/superpowers/specs/2026-12-22-own-checkout-design.md (wins over this plan). **Step 1:** draft PR #571; its report is `tipme-notes/own-checkout/report-step1.md` ("What step 2 uses" lists the routes, types and refusals).

**Board (source of truth for looks and words):** `/Users/dev/Workspace/SynqHQ/Tipme/.claude/own-checkout-design-22dec/` (`py.css`, `py.js`, `build.py`; open `index.html` at `#/pay`). 39 states: PY1 (11), PY2 (9), PY3 (9), PY4 (6), PY5 (4). Read-only.

## Constraints

- Copy the board's layout, words and motion exactly. If something can't be done as drawn, do the nearest thing and list it; no new design.
- The page follows the creator's Page Studio style as the receipts do (Classic fallback), header = logo only, one-line plain footer at the bottom of the screen on short pages. Loading is a light tint with a faint glow, never dark.
- Success, amounts and fees come only from our API. The partner's `succeeded` shows "Confirming" and nothing more; the receipt page says paid.
- Card details never reach our code. The email goes from the browser straight to the partner: never to our API, logs, error reports, analytics or storage.
- The payment secret and receipt token never go in an address sent to a server, a log, an error report or storage beyond what the receipt already does for its token. Find how `/tip/<tipId>` gets its token and use the same way.
- The partner is never named in anything a visitor reads. Their script address is unavoidable in the page's policy and source.
- Never call the partner, sandbox included. Never run `scripts/own-checkout-sandbox.mjs`; read it for how their script is used.
- Off, every other page keeps its policy and its scripts byte for byte. No migration, no new dependency.

## Tasks (test first, one commit each)

1. **Policy.** `apps/web/src/lib/security-headers.ts` and `proxy.ts`: only on `/pay/…`, the partner's checkout address for this environment in `script-src` and `frame-src`, and `connect-src` limited to the payment and tip-status calls as far as a policy can express it. Not indexed, no referrer, no caching. The page is always entered with a full load.
2. **Pretend browser script**, for local and CI only, matching the parts of the partner's script the page uses (see the sandbox page): mount the three card fields, method choice, email, confirm, code step, transfer details, cancel, events. It works with step 1's pretend partner, so a pretend payment settles through the ordinary pretend webhook path. It must be impossible to load on a live copy.
3. **Payment logic**, separate from the drawing, as a small state machine with unit tests: load the script (8 seconds, then `ui: 'hosted'` and go there), open the payment, card, code step, declined and try again, transfer, countdown, "I've sent it", changing method, finishing. Rules from step 1: use the `ui` in the answer; `waiting` and `checking` are both payable; on 503 `PROVIDER_OUTCOME_UNKNOWN` ask again shortly a few times, then say so; a repeat of a paid payment also fires `succeeded`; Pay disappears once it succeeded.
4. **The page and its 39 states**, phone and desktop. Changing from a transfer asks "Have you sent the money?" first; if the partner refuses the cancel, the page stays and says the payment may still arrive.
5. **Callers.** The tip form, the tip button's flow and the developer checkout page already follow `checkoutUrl`; prove each one lands on `/pay/<tipId>` with its token and returns to the right receipt.
6. **Switch.** Remove `notBuilt` from `own_checkout` and update its tests and `docs/runbooks/settings-and-switches.md`, with owner steps for a staging test: card, code, declined, transfer, reload during a transfer, back, blocked script, switch off mid-payment.

## Tests that must exist

Unit tests for the state machine. Browser tests with the pretend partner: pay by card to the receipt; declined then paid; code step; transfer paid; reload during a transfer keeps the same account details; script blocked goes to the hosted page; expired quote and hold refused with the board's words; the policy on `/pay` and unchanged elsewhere; a payment finished in another tab. Keyboard, focus, axe, reduced motion, 320/390/1440 without sideways scroll. The email and secret appear in no request to our API.

## Working rules

- One web build at a time (`pgrep` first), one push at a time. Run only the tests you touch locally; CI runs the rest. Browser tests on lane 5.
- Use your own throwaway Postgres and Redis on other ports; never start or stop the shared containers.
- Draft PR to `dev`, repo template, photos on the `pr-assets` branch (`pr-<number>/`), phone and desktop for each state group.
