import { codeMail } from './sign-in-code.js';

/** The code a developer types before a live API key is made or rolled (public API step 6a). */
export const developerLiveKeyCode = codeMail({
  id: 'developer_live_key_code',
  subject: 'Confirm your new live API key',
  heading: 'Confirm your new live key',
  intro:
    'Enter this code to make or roll a live API key. Live keys work with real tips on your own pages.',
  reason:
    'You get this email because someone asked to make or roll a live API key on your TipMe account. If it wasn’t you, don’t share this code, and contact support@usetipme.xyz straight away.',
});
