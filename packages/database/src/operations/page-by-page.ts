import { isDatabaseAvailabilityFailure } from './errors.js';

/** Told about each page that was skipped. The error is for the log: never a page's id or name. */
export type OnPageFailure = (error: unknown) => void;

/**
 * One page after another. A page whose own data fails is told to `onFailure` and skipped, and the
 * rest go on. The database being away is not about one page: that still stops the run.
 */
export async function pageByPage<T>(
  pages: Iterable<T>,
  work: (page: T) => Promise<void>,
  onFailure: OnPageFailure = () => undefined,
): Promise<void> {
  for (const page of pages) {
    try {
      await work(page);
    } catch (error) {
      if (isDatabaseAvailabilityFailure(error)) throw error;
      onFailure(error);
    }
  }
}
