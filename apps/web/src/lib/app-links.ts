// Links that open the phone app (ADR-0021). A phone that has the app asks this website, once, which of
// its addresses the app may open, and whose app that is: Apple reads one file, Google the other. Both
// say who signed the app, which is public. With nothing set, both are 404 and every link opens here.
//
// Pure so it can be tested without Next; the two route files serve it.

/** The app's name in both stores (apps/mobile/app.config.ts). */
const APP = 'xyz.usetipme.app';

export const APP_LINK_FILES = [
  '/.well-known/apple-app-site-association',
  '/.well-known/assetlinks.json',
] as const;

type Env = Record<string, string | undefined>;

interface Component {
  '/': string;
  '?'?: Record<string, string>;
  '#'?: string;
  exclude?: true;
}

/**
 * The first that matches decides. A payment or a bank set-up started in the phone's browser comes back
 * to that browser: the app may hold another login, or none. Signing in, recovery and reset links stay
 * here too, and so does every page supporters see.
 */
const COMPONENTS: Component[] = [
  { '/': '/dashboard*', '#': 'plan', exclude: true },
  { '/': '/dashboard/business', '#': 'money', exclude: true },
  {
    '/': '/dashboard/settings',
    '?': { 'payment-account': '?*' },
    exclude: true,
  },
  { '/': '/dashboard/giving', '?': { 'direct-account': '?*' }, exclude: true },
  { '/': '/dashboard' },
  { '/': '/dashboard/*' },
  { '/': '/sign-up/claim' },
];

/** Apple's file, or null until the team that signs the app is set. */
export function appleLinks(env: Env): {
  applinks: { details: { appIDs: string[]; components: Component[] }[] };
} | null {
  const team = env['APP_LINKS_APPLE_TEAM_ID'] ?? '';
  if (!/^[A-Z0-9]{10}$/.test(team)) return null;
  return {
    applinks: {
      details: [{ appIDs: [`${team}.${APP}`], components: COMPONENTS }],
    },
  };
}

/**
 * Google's file, or null until the keys the app is signed with are set: SHA-256 fingerprints with a
 * comma between them (the store's own key, and the upload key for a build put on a phone by hand).
 * Which addresses open is in the app itself (its intent filters).
 */
export function androidLinks(env: Env):
  | {
      relation: string[];
      target: {
        namespace: 'android_app';
        package_name: string;
        sha256_cert_fingerprints: string[];
      };
    }[]
  | null {
  const prints = (env['APP_LINKS_ANDROID_CERTS'] ?? '')
    .split(',')
    .map((one) => one.trim());
  if (!prints.every((one) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(one)))
    return null;
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: APP,
        sha256_cert_fingerprints: prints,
      },
    },
  ];
}

/** The answer for either file: JSON as both ask, kept an hour, or 404 while nothing is set. */
export function appLinksAnswer(body: object | null): Response {
  return body
    ? Response.json(body, {
        headers: { 'Cache-Control': 'public, max-age=3600' },
      })
    : new Response(null, {
        status: 404,
        headers: { 'Cache-Control': 'no-store' },
      });
}
