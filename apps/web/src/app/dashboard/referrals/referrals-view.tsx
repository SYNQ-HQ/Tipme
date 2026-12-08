'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { MyReferrals } from '@tipme/contracts';
import { Button, EmptyWell, Skeleton } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { qrMatrix, renderQrPixels, styleById } from '@/lib/qr-render';
import { copyLink, SHARE_WORDS, shareOrCopy } from '@/lib/referral-share';
import { apiFetch } from '@/lib/session-client';
import { ReferralsPanel } from './referrals-panel';

type Read =
  | { kind: 'loading' }
  | { kind: 'off' }
  | { kind: 'failed' }
  | { kind: 'ready'; data: MyReferrals };

/** The code as black modules on white with its quiet zone (the "Clean" look: it always scans). */
function paintQr(canvas: HTMLCanvasElement, url: string, scale: number) {
  const pixels = renderQrPixels(qrMatrix(url), styleById('clean'), { scale });
  canvas.width = pixels.width;
  canvas.height = pixels.width;
  canvas
    .getContext('2d')
    ?.putImageData(
      new ImageData(
        new Uint8ClampedArray(pixels.data),
        pixels.width,
        pixels.width,
      ),
      0,
      0,
    );
}

function ReferralQr({ link, code }: { link: string; code: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) paintQr(canvas.current, link, 6);
  }, [link]);
  const download = () => {
    const big = document.createElement('canvas');
    paintQr(big, link, 24);
    big.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `tipme-referral-${code}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, 'image/png');
  };
  return (
    <div className="referrals__qr">
      <canvas
        ref={canvas}
        role="img"
        aria-label="QR code for your referral link"
      />
      <Button variant="secondary" onClick={download}>
        Download QR code
      </Button>
    </div>
  );
}

/**
 * Dashboard → Referrals (spec 2026-12-08 §8), for every account. The API answers 404 while the
 * `referrals` switch is off; the menu hides the link then, and an opened address says so.
 */
export default function ReferralsPage() {
  const [read, setRead] = useState<Read>({ kind: 'loading' });
  const [status, setStatus] = useState('');
  const show = useCallback(
    (result: Awaited<ReturnType<typeof apiFetch<MyReferrals>>>) =>
      setRead(
        result.ok
          ? { kind: 'ready', data: result.data }
          : result.status === 404
            ? { kind: 'off' }
            : { kind: 'failed' },
      ),
    [],
  );
  const load = useCallback(
    async () => show(await apiFetch<MyReferrals>('/v1/referrals/me')),
    [show],
  );
  useEffect(() => {
    void apiFetch<MyReferrals>('/v1/referrals/me').then(show);
  }, [show]);

  if (read.kind === 'loading')
    return (
      <div className="dashboard-section referrals">
        <h1>Referrals</h1>
        <Skeleton label="Loading your referrals" />
      </div>
    );
  if (read.kind === 'off')
    return (
      <div className="dashboard-section referrals">
        <h1>Referrals</h1>
        <EmptyWell title="Referral links aren’t on yet">
          <p>When they are, your link and its counts appear here.</p>
        </EmptyWell>
      </div>
    );
  if (read.kind === 'failed')
    return (
      <div className="dashboard-section referrals">
        <h1>Referrals</h1>
        <LoadFailed title="We couldn’t load your referrals" onRetry={load} />
      </div>
    );
  const { data } = read;
  return (
    <ReferralsPanel
      data={data}
      status={status}
      onCopy={() =>
        void copyLink(data.link, navigator).then((answer) =>
          setStatus(SHARE_WORDS[answer]),
        )
      }
      onShare={() =>
        void shareOrCopy(data.link, navigator).then((answer) =>
          setStatus(SHARE_WORDS[answer]),
        )
      }
      qr={<ReferralQr link={data.link} code={data.code} />}
    />
  );
}
