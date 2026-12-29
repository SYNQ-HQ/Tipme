import { codeMail } from './sign-in-code.js';

/**
 * The code a developer types before a live API key is made or rolled (public API step 6a), (step 8, fix
 * round 1) before an app's client secret is made or rolled or their own app gets live access, and before
 * a live webhook is added, moved or given a new secret.
 */
export const developerLiveKeyCode = codeMail({
  id: 'developer_live_key_code',
  subject: 'Confirm your live key or webhook',
  heading: 'Confirm your live key or webhook',
  intro:
    'Enter this code to make or roll a live API key, to add or change a live webhook, or to give your own app live access. They all work with real tips on your own pages.',
  reason:
    'You get this email because someone asked to make or roll a live API key, change a live webhook or give an app live access on your TipMe account. If it wasn’t you, don’t share this code, and contact support@usetipme.xyz straight away.',
});
