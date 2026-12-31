import { codeMail } from './sign-in-code.js';

/** The code that opens a locked browser (ADR-0026). */
export const browserUnlockCode = codeMail({
  id: 'browser_unlock_code',
  subject: 'Unlock TipMe in your browser',
  heading: 'Unlock TipMe',
  intro: 'Type this code in the browser that is locked.',
  reason:
    'You get this email because someone asked to unlock a browser where your TipMe account is signed in. If it wasn’t you, don’t share this code. Sign in and end your other sessions in Settings.',
});
