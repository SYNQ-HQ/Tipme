import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra ?? {}) as {
  api?: string;
  web?: string;
};
const bare = (origin: string) => origin.replace(/\/+$/, '');

/** Where the API answers. Empty: this build knows no server, so only the demo opens. */
export const API_ORIGIN = bare(extra.api ?? '');
/** The website's own address: people's links, and the Origin the API asks every change to name. */
export const WEB_ORIGIN = bare(extra.web ?? 'https://www.usetipme.xyz');
/** A stand-in address for calls in a build with no server: they are all answered by the demo. */
export const DEMO_ORIGIN = 'https://demo.tipme.invalid';
export const HAS_SERVER = API_ORIGIN !== '';

// The shared client reads its address from the website's own setting as it loads (lib/session-client.ts),
// so this file comes before anything that might load it (boot.ts).
process.env.NEXT_PUBLIC_API_ORIGIN = API_ORIGIN || DEMO_ORIGIN;

/**
 * The test copy lets a call in only with its own password, so there every call carries the phone's cookies,
 * as the website's build for it does. Read from the address, so no build can forget to say it. Anywhere
 * else a call that needs no sign-in never says who is asking.
 */
const TEST_COPY = /^https:\/\/([\w-]+\.)*staging\./.test(API_ORIGIN);
process.env.NEXT_PUBLIC_PREVIEW_GATE = TEST_COPY ? 'on' : '';
