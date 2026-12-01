# Studio design check: show the spot (short design)

Owner, 1 Dec 2026 (staging screenshot of Page Studio > Check): the card "A photo will look blurry — Gallery photo 1: 1,254 pixels wide, shown at up to 1,440" doesn't show which photo, and the live preview shows only the top of the page, so the person can't find it. "We need those hints on the preview."

## Intent

Every design-check finding that points at a spot on the page shows that spot: in the card, and on the live preview.

## Decided by the owner

- Scope: **every finding with a spot** (1 Dec), not only photo findings. Findings about the whole page (page weight total, "comes with your plan" for style/accent, missing links) stay plain cards.
- Built as its own Studio PR, alongside the Giving fix wave.

## Design (coordinator's proposal, shown to the owner as a sketch and approved with the scope)

1. **The card:** a finding about a photo shows a small thumbnail of that exact photo (gallery: the exact image, not the first). Each finding with a spot carries a number (1, 2, …) in the order the panel lists them, and a "Show me" action next to its fixes.
2. **The preview:** each spot is marked inside the preview with an outline and the matching number badge. "Show me" (and choosing the card) scrolls the preview to that spot and draws attention to it (no motion when reduced motion is set). Markers follow edits live, because the check re-runs on every change.
3. **Precision:** a finding names its exact target. `StudioIssue.at` gains an optional `image` (the gallery image id) so "Gallery photo 1" can be found without parsing text. Blocks are found by block id; the cover and the name by fixed targets.
4. **Public pages unchanged:** markers exist only in the /studio-preview document. Any hooks the renderer needs (e.g. data attributes) appear only in preview mode, or are proven not to change the public page's markup; Classic stays byte-identical.

## Findings with a spot (from packages/contracts/src/studio-check.ts)

- Issues: pro-only (block), photo-resolution (block + image), photo-alt (block + first undescribed image), empty-block, broken-video, long-word (block), page-weight (its heaviest block, when named).
- Notices: name-fallback (the name), cover-photo (the cover area).
- Without a spot: pro-only on style/accent, missing-links, page-weight with no heaviest block.

## Left to the builder

Marker look (must pass the owner's design tests: ≥3:1 non-text contrast on every style, light and dark, forced colours, 44 px targets), the message added to preview-message.ts, phone-tab ('small' frame) behaviour, how a spot off-screen in the desktop frame is reached.

## Non-goals

No new check rules; no change to what blocks publishing; nothing on the public page.
