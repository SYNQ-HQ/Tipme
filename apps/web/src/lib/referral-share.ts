/** What the browser offers for sharing; `navigator` in the app, a stand-in in tests. */
export interface ShareTarget {
  share?: (data: { url: string }) => Promise<void>;
  clipboard?: { writeText: (text: string) => Promise<void> };
}

export type ShareAnswer = 'shared' | 'copied' | 'cancelled' | 'failed';

/** Copies `url`; 'failed' when the clipboard is missing or blocked. */
export async function copyLink(
  url: string,
  target: ShareTarget,
): Promise<'copied' | 'failed'> {
  try {
    if (!target.clipboard) return 'failed';
    await target.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/**
 * Share (spec 2026-12-08 §8): the phone's share sheet where there is one, else Copy. Closing the
 * sheet is the person's choice, not an error; a sheet that fails for another reason copies instead.
 */
export async function shareOrCopy(
  url: string,
  target: ShareTarget,
): Promise<ShareAnswer> {
  if (typeof target.share === 'function') {
    try {
      await target.share({ url });
      return 'shared';
    } catch (error) {
      if ((error as { name?: unknown } | null)?.name === 'AbortError')
        return 'cancelled';
    }
  }
  return copyLink(url, target);
}

/** What the status line says after Copy or Share. */
export const SHARE_WORDS: Record<ShareAnswer, string> = {
  shared: 'Shared',
  copied: 'Link copied',
  cancelled: '',
  failed: 'Couldn’t copy. Select the link and copy it.',
};
