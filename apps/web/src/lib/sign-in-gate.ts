// Owner, 15 Dec 2026: a signed-in person opening /sign-in never sees the form flash. The server
// can't read the browser's signed-in note (lib/signed-in-hint), so a head script does, before
// first paint: with the note, <html> gets SIGN_IN_WAIT_CLASS and CSS (globals.css, .signin-gate)
// holds the card's box with a waiting line in place of the form until the session check decides
// (sign-in-view.tsx). Without the note, nothing changes. The script's own timer, and the view's,
// show the form after SIGN_IN_WAIT_MS if the check never answers, so it can never stick.

/** On <html> while /sign-in waits for the session check. */
export const SIGN_IN_WAIT_CLASS = 'tm-signin-wait';

/** The longest the form stays hidden. */
export const SIGN_IN_WAIT_MS = 3000;

/** Mirrors lib/signed-in-hint's SIGNED_IN_HINT_KEY (the test checks they match). */
const HINT_KEY = 'tipme:signed-in';

/** ES5 and self-contained (an inline script, which the CSP allows). */
export const SIGN_IN_GATE_SCRIPT = `(function () {
  var note = null;
  try { note = localStorage.getItem('${HINT_KEY}'); } catch (e) {}
  if (note !== '1') return;
  var root = document.documentElement;
  root.classList.add('${SIGN_IN_WAIT_CLASS}');
  setTimeout(function () { root.classList.remove('${SIGN_IN_WAIT_CLASS}'); }, ${SIGN_IN_WAIT_MS});
})();`;
