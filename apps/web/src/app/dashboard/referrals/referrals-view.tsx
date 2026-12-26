'use client';
import { useEffect, useRef, useState } from 'react';
import { Button, EmptyWell, Skeleton } from '@tipme/ui';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { downloadReferralQr, paintReferralQr } from '@/lib/referral-qr';
import { copyLink, SHARE_WORDS, shareOrCopy } from '@/lib/referral-share';
import { ReferralsPanel } from './referrals-panel';
import { useReferrals } from './use-referrals';

function ReferralQr({ link, code }: { link: string; code: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) paintReferralQr(canvas.current, link, 6);
  }, [link]);
  return (
    <div className="referrals__qr">
      <canvas
        ref={canvas}
        role="img"
        aria-label="QR code for your referral link"
      />
      <Button
        variant="secondary"
        onClick={() => downloadReferralQr(link, code)}
      >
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
  const { read, load } = useReferrals();
  const [status, setStatus] = useState('');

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
