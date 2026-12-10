// One switch for the e2e suite's UI checks: axe (expectAccessible and every direct AxeBuilder run)
// and exact-look assertions (a colour, shadow, font, border, opacity, the press transform…), which
// go through look() in ./helpers. Behaviour is never behind it: visibility, copy, roles and labels,
// navigation, focus, reduced motion, forced colours, overflow and touch targets stay enforced.
//
// The owner, 10 Dec 2026, while the UI is redone: "We should ignore for now even. We have no idea
// how the final ui would be yet." So the default is `ignore`. To turn them back on, set
// TIPME_UI_CHECKS: enforce in ci.yml's e2e env (the commented-out line there), or locally
// `TIPME_UI_CHECKS=enforce pnpm test:e2e`. docs/design/VISUAL-QUALITY-GATE.md.
export type UiChecks = 'enforce' | 'ignore';

export const uiChecks = (value: string | undefined): UiChecks =>
  value === 'enforce' ? 'enforce' : 'ignore';

export const UI_CHECKS: UiChecks = uiChecks(process.env.TIPME_UI_CHECKS);
