// The poster Get ready and Verification's decisions (the Giving board's G11, 15 Dec 2026), pure so
// node --test reads them. Relative imports only.

type StepState = 'done' | 'current' | 'waiting';

/** A step's lamp (board .gsteps .lamp): lit with a tick when done, ringed at the current step. */
export const lampOf = (state: StepState): 'done' | 'now' | 'off' =>
  state === 'done' ? 'done' : state === 'current' ? 'now' : 'off';

/**
 * Whether a step's line shows under its name, as today's checklist: the categories link always,
 * and what to do at the current step.
 */
export const stepHintShown = (id: string, state: StepState): boolean =>
  id === 'categories' || state === 'current';

/** The sent documents' papers lean left, then right (board .gdoc, --r ±2deg). */
export const paperLean = (index: number): number => (index % 2 ? 2 : -2);
