import { MOVE_FINISHED } from '@/lib/collect-move';

/** How long Home says it is done. An app stays open for days, a visit to the website doesn't. */
const NEWS_MS = 3_600_000;

export const markFinished = (): void =>
  sessionStorage.setItem(MOVE_FINISHED, String(Date.now()));

/** Whether they moved to You collect here within the hour. */
export const justFinished = (now: Date): boolean => {
  const at = Number(sessionStorage.getItem(MOVE_FINISHED) ?? 0);
  return at > 0 && now.getTime() - at < NEWS_MS;
};
