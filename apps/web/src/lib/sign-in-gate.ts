// Owner, 15 Dec 2026: a signed-in person opening /sign-in never sees the form flash. The server
// can't read the browser's signed-in note (lib/signed-in-hint), so a head script does, before
// first paint: with the note, <html> gets SIGN_IN_WAIT_CLASS and CSS (globals.css, .signin-gate)
// hides the form (its box stays) behind a waiting line until the session check decides
// (sign-in-view.tsx). Without the note, nothing changes. The script leaves its start time, so the
// check keeps the same deadline: after SIGN_IN_WAIT_MS the form shows, and is never hidden again.

/** On <html> while /sign-in waits for the session check. */
export const SIGN_IN_WAIT_CLASS = 'tm-signin-wait';

/** The longest the form stays hidden. */
export const SIGN_IN_WAIT_MS = 3000;

/** Where the head script leaves its start time (ms) for the check on this page load. */
export const SIGN_IN_GATE_STARTED = 'tmSignInGate';

/** Mirrors lib/signed-in-hint's SIGNED_IN_HINT_KEY (the test checks they match). */
const HINT_KEY = 'tipme:signed-in';

/** ES5 and self-contained (an inline script, which the CSP allows). */
export const SIGN_IN_GATE_SCRIPT = `(function () {
  var root = document.documentElement;
  window.${SIGN_IN_GATE_STARTED} = Date.now();
  var note = null;
  try { note = localStorage.getItem('${HINT_KEY}'); } catch (e) {}
  if (note !== '1') return;
  root.classList.add('${SIGN_IN_WAIT_CLASS}');
  setTimeout(function () { root.classList.remove('${SIGN_IN_WAIT_CLASS}'); }, ${SIGN_IN_WAIT_MS});
})();`;

/**
 * Whether the card may keep waiting now: only on the page load the head script started, and only
 * inside its time limit. The check never adds the waiting state, it only takes it away (on a 401,
 * a failed check, or here): so a form already shown is never hidden again, and a waiting state left
 * on <html> by an earlier visit (a client navigation back) never outlives the limit.
 */
export function keepWaiting(
  win: Record<string, unknown>,
  now: number,
): boolean {
  const started = win[SIGN_IN_GATE_STARTED];
  return typeof started === 'number' && now - started < SIGN_IN_WAIT_MS;
}
