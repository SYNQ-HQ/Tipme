# Giving: get ready to take gifts: design

Date: 10 Dec 2026. Status: built (PR pending). Approved by the owner, 10 Dec ("Sure, let's go", after Claude proposed the checklist and
recommended it over a required registration step). Builds on `2026-11-23-tipme-giving-design.md` §6.2 and §6.6.
Not an approval of anything regulatory: never "approved", "licensed" or "regulated"; never the partner's name.

## 1. Intent

The owner registered an organisation on staging (10 Dec) and found a dead end. The Giving tab says "Not verified
yet" but offers no way to send anything. Ops shows "Nothing sent yet". QR codes and the plan wait on a verification
nobody can start. The categories list is broken: six buttons on one line squeeze each name to one letter wide.
Owner: "there's nothing telling me on the giving UI that I need to be verified … Can we make this smooooth."

Why: during phase 1, Claude ruled (G-R38) to keep the owner's verification screens out, because how organisations
would be verified was still open. The 9 Dec phase 2 decisions settled that, and G-R38 was never lifted. The API is
built: `GET/PUT /v1/me/giving/organisations/:id/verification`, `POST …/documents`, `POST …/submit`. Staff verify, ask
for more, suspend and restore in /ops. This design lifts G-R38.

## 2. Goals

- R1. After "Register an organisation", the owner lands on the Giving tab with a **Get ready to take gifts**
  checklist at the top. It shows until the organisation is verified:
  1. Organisation created (done).
  2. Your categories are ready (done: defaults exist), with a link to Categories.
  3. **Send for verification**: open while the verification state is `not_started`, `draft` or `more_needed`.
  4. **TipMe is checking**: while `submitted`.
  5. **Verified**: the page takes gifts. The checklist goes; the Verification section says verified, and the next
     steps are the link and QR codes.
- R2. **Send for verification** form: registered name, registration number (CAC), contact person, an optional note on
  authority, and one upload per required document from the API (`requiredDocuments`: registration certificate,
  proof of authority to receive funds; PDF, PNG or JPEG, 5 MB each). Details save as a draft; **Send to TipMe**
  is enabled only when nothing is `missing`. Read-only while `submitted` or `approved`. With `more_needed`, TipMe's
  note (`staffNote`) is shown at the top with the form open again.
- R3. **No dead ends.** Everything that waits on verification (QR codes, plan, the public-page preview) says so in one
  line and links to the checklist step: "Send for verification", or "TipMe is checking" once sent.
- R4. **Outcome notices.** The outcome email exists (`giving_verification_outcome`). Add the in-app notice for both
  outcomes (verified; more needed, with TipMe's note), linking to the organisation's Giving tab.
- R5. **Categories list.** The name and address get the full row width. Actions become **Edit** and a **More** menu
  (Up, Down, Hide, Archive, Delete; delete keeps its confirmation), on phone and desktop, keyboard reachable.
- R6. Suspended organisations: unchanged (no checklist, existing suspended text).

## 3. Approaches

| Approach                                                      | Trade-off                                                                                             | Outcome                   |
| ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------- |
| A. Verification as a required step inside registration        | No way to miss it, but a church without its CAC documents to hand can't finish registering or explore | Dropped                   |
| B. Checklist on the Giving tab, verification as its main step | They can set up while they gather documents; always clear what's next                                 | **Owner's pick (10 Dec)** |

## 4. Left to the builder

Component and copy-key names (all words in `GIVING_COPY`, tested as today); upload progress and error states, reusing
the dispute-evidence upload pattern if it fits; notification kind names. Update `tests/e2e/giving-setup.spec.ts`,
which asserts no upload (G-R38), and the register form's G-R38 comment. Phone 390 and desktop 1440 screenshots in the
PR. Accessibility and exact-look checks are advisory during the redesign; behaviour checks stay enforced.
