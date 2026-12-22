'use client';
import { useState } from 'react';
import type { CSSProperties } from 'react';
import type { MomentView } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { usePanel } from '@/components/dashboard/use-panel';
import { trackOwnPage } from '@/lib/analytics';
import { momentCopy } from '@/lib/poster-home-lower';
import { apiFetch } from '@/lib/session-client';
import { PosterSticker } from '@/components/dashboard-poster/poster-sticker';

/**
 * The moments card (reference `.moment`): the newest moment in big words, and a switch that puts it
 * on the public page for 14 days or takes it off again. Sharing never shows what was given.
 */
export function MomentCard({ fresh }: { fresh: boolean }) {
  const { profile } = useRecipient();
  const panel = usePanel<MomentView[]>('/v1/me/moments', {
    live: ['moments.changed'],
  });
  // Read once, not on every render: rendering stays pure.
  const [now] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  const moment = momentCopy(panel.data, now, fresh);
  const toggle = async () => {
    if (!moment.id || busy) return;
    setBusy(true);
    const on = !moment.shared;
    const result = await apiFetch(`/v1/me/moments/${moment.id}/share`, {
      method: on ? 'POST' : 'DELETE',
      ...(on ? { body: {} } : {}),
    });
    if (result.ok) {
      if (on)
        trackOwnPage('moment_shared', {
          handle: profile.handle,
          surface: 'moments',
        });
      setSaid(on ? 'Shared on your page' : 'Removed from your page');
      await panel.reload();
    } else setSaid('That didn’t work. Try again.');
    setBusy(false);
  };
  return (
    <div className="dp-moment">
      <PosterSticker
        kind="heart"
        style={{ '--sr': '12deg' } as CSSProperties}
      />
      <small>Moments</small>
      {moment.title !== null && <p>{moment.title}</p>}
      {moment.id && (
        <>
          <div className="dp-swrow">
            <button
              type="button"
              className="dp-sw"
              role="switch"
              aria-checked={moment.shared}
              aria-label="Share this moment on my page"
              disabled={busy}
              onClick={() => void toggle()}
            />
            <span className="dp-swlabel">Share on my page</span>
          </div>
          <p role="status" className="dp-swsaid">
            {said}
          </p>
          <small className="dp-swnote">
            Sharing shows the moment on your page, never what you were given.
          </small>
        </>
      )}
    </div>
  );
}
