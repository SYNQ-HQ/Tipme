import { answerFrom } from './answer';
import { DEMO_REFUSED, subscribeDemo } from './mode';
import { PARTS } from './parts';

// What was changed in the demo goes when it is left, or started again.
subscribeDemo(() => PARTS.forEach((part) => part.reset?.()));

export async function demoAnswer(
  path: string,
  init?: RequestInit,
): Promise<Response> {
  const { response, refused } = await answerFrom(PARTS, path, init);
  if (refused) window.dispatchEvent(new Event(DEMO_REFUSED));
  return response;
}
