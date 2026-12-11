'use client';
import { useEffect, useState } from 'react';

/**
 * A blob as an object URL, made in an effect and revoked when the blob changes or the component
 * unmounts: document bytes live only in memory, for as long as they are on screen.
 */
export function useObjectUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<{ blob: Blob; url: string } | null>(null);
  useEffect(() => {
    if (!blob) return;
    const made = URL.createObjectURL(blob);
    // The URL can only be made here (it must be revoked by this same effect's cleanup).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setUrl({ blob, url: made });
    return () => {
      URL.revokeObjectURL(made);
      setUrl(null);
    };
  }, [blob]);
  return blob && url?.blob === blob ? url.url : null;
}
