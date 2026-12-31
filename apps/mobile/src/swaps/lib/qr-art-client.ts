import { useEffect, useState } from 'react';
import { fetchArt } from '@web/lib/qr-art-client';
import { dataAddress } from '~/qr/art';

export * from '@web/lib/qr-art-client';

interface Drawn {
  /** The design, link and colour it belongs to. */
  key: string | null;
  url: string | null;
  preview: boolean;
  version: number;
  error: { id: string; message: string; code: string } | null;
}
const NOTHING: Drawn = {
  key: null,
  url: null,
  preview: false,
  version: 0,
  error: null,
};

/**
 * A Pro design's picture, as the website's hook gives it. Its address holds the picture itself: a phone has
 * no `URL.createObjectURL` that a printed page or a saved picture could read.
 */
export function useArtImage(
  id: string | null,
  size: number,
  refresh?: string,
  campaign?: string,
  colour?: string,
) {
  const key = id
    ? `${id}${campaign ? `@${campaign}` : ''}${colour ? `~${colour}` : ''}`
    : null;
  const [drawn, setDrawn] = useState<Drawn>(NOTHING);
  useEffect(() => {
    if (!id || !key) return;
    let live = true;
    const failed = (message: string, code: string) => {
      if (live)
        setDrawn((old) => ({ ...old, error: { id: key, message, code } }));
    };
    void fetchArt(id, size, campaign, colour).then(async (result) => {
      if ('error' in result) return failed(result.error, result.code);
      const url = await dataAddress(result.blob).catch(() => null);
      if (!url)
        return failed(
          'We couldn’t draw this design. Please retry.',
          'INTERNAL_ERROR',
        );
      if (live)
        setDrawn((old) => ({
          key,
          url,
          preview: result.preview,
          version: old.version + 1,
          error: null,
        }));
    });
    return () => {
      live = false;
    };
  }, [id, size, refresh, campaign, colour, key]);
  return {
    id: drawn.key,
    url: drawn.url,
    previous: null,
    version: drawn.version,
    preview: drawn.preview,
    error: drawn.error?.id === key ? drawn.error : null,
    /** True when the picture on hand is this design's, for this link. */
    ready: drawn.key === key && drawn.url !== null,
    clearPrevious: () => undefined,
  };
}
