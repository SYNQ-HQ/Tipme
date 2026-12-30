import { answerFrom } from './answer';
import { PARTS } from './parts';
import { hangUp } from './stream';

/** Where the app thinks TipMe is in a test (setup.ts). */
const SERVER = /^https:\/\/api\.test(?=\/)/;

/** Changes the app sent that no part acts out, since the last `startOver`. */
export const notActedOut: string[] = [];

/**
 * TipMe's server as the tests have it: made-up people and money, answered from memory. It stands where the
 * network would, under the app's own fetch, so nothing in a test ever reaches the real one.
 */
export async function madeUpServer(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const url = input instanceof Request ? input.url : String(input);
  if (!SERVER.test(url)) throw new TypeError(`No network in a test: ${url}`);
  const response = await answerFrom(PARTS, url.replace(SERVER, ''), init);
  if (response.status === 403 && init?.method)
    notActedOut.push(`${init.method} ${url.replace(SERVER, '')}`);
  return response;
}

/** Everything as it was first recorded: what an earlier test changed is forgotten. */
export function startOver(): void {
  PARTS.forEach((part) => part.reset?.());
  notActedOut.length = 0;
  hangUp();
}
