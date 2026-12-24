'use client';

/**
 * Shares a drawn report card as a PNG: the phone's share sheet when it can take a file, a download
 * otherwise. Moved unchanged out of the weekly report and the monthly recap, which both use it.
 * `download` skips the share sheet (the poster card's "Download image"). Says what happened, for screens that
 * tell the person: 'closed' is the share sheet put away without sharing.
 */
export async function shareCardImage(
  canvas: HTMLCanvasElement,
  name: string,
  title: string,
  download = false,
  /** The link to send with the picture, where there is one. */
  url?: string,
): Promise<'shared' | 'closed' | 'saved' | 'failed'> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/png'),
  );
  if (!blob) return 'failed';
  const file = new File([blob], name, { type: 'image/png' });
  if (
    !download &&
    typeof navigator.share === 'function' &&
    navigator.canShare?.({ files: [file] })
  ) {
    return navigator
      .share({ files: [file], title, ...(url ? { url } : {}) })
      .then(
        () => 'shared' as const,
        () => 'closed' as const,
      );
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  return 'saved';
}
