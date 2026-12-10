# Component standards

`packages/ui` owns reusable state styling; `apps/web` owns product composition and data.

## Required states

Interactive primitives expose rest, hover where supported, pressed, focus-visible, busy, disabled, selected, invalid, and forced-colors behavior. Visible targets are at least 44px. Labels, hints, and errors remain programmatically associated.

## Physical behavior

Buttons (`tm-button`, 9 Dec 2026) are flat, solid and springy: no gradient, bevel or glossy edge. Hover (a real pointer only) rises 2px, deepens the colour and adds a soft shadow; a press goes in at once (scale .97, no shadow); the release springs back. Only transform, colours and the shadow are animated, and reduced motion keeps the colour changes. Values and variants are the `--btn-*` tokens in `packages/ui/src/tokens.css` and `DECISION-LOG.md` (9 Dec 2026). Other controls that are keys (amount choices, the lever) keep the raised material for now. Selected amount keys use signature material plus a non-color indication. Inputs are recessed without appearing unavailable. Focus rings sit outside the material and are never clipped; a button's is 2px purple (lighter on a dark ground) with a 2px offset.

## Boundaries

Shared UI never imports app finance logic. App components may compose primitives but do not reproduce their state CSS. Do not create a second UI package or add a component framework.
