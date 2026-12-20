'use client';
import { useState } from 'react';
import { Slip } from '@tipme/ui';
import { ReasonAction } from '@/components/ops/reason-action';
import { revealPersonEmail } from '@/components/ops/use-people-list';
import { DevelopersTabs } from '@/components/ops/developers-tabs';
import { GiantCount, PosterHead } from '@/components/ops/ops-poster-parts';
import type { StickerKind } from '@/components/landing/sticker';

// Parts every Ops → Developers page shares (public API step 10, boards O1–O4).

/** The board's "Not part of your role" slip. */
export function NotYourRole({ permission }: { permission: string }) {
  return (
    <div className="ops-dps-page ops-today">
      <Slip tone="neutral" title="Not part of your role" dense>
        This needs <code>{permission}</code>. Ask a staff owner if you need it.
      </Slip>
    </div>
  );
}

/** A Developers page the person may not read: the head says Locked, then the slip. */
export function LockedPage({
  title,
  chip,
  sticker,
}: {
  title: string;
  chip: string;
  sticker: { kind: StickerKind; tilt: number };
}) {
  return (
    <div className="dp ops-now ops-platform-poster ops-dev-poster">
      <PosterHead
        title={title}
        chip={chip}
        hi={`${title} needs developers.view.`}
        big={<GiantCount value="Locked." label={`${title}:`} />}
        say={null}
        sticker={sticker}
      />
      <DevelopersTabs />
      <NotYourRole permission="developers.view" />
    </div>
  );
}

/** The host of an address, or the address when it isn't one. */
export function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * The owner as boards O2 and O4 show them: the handle, the email masked, and "Reveal…" for staff with
 * private.view. The reveal is People's own (`POST /v1/ops/users/:id/reveal`): a reason and a fresh
 * code, audited with the reason, as everywhere in admin.
 */
export function OwnerReveal({
  handle,
  userId,
  maskedEmail,
  canReveal,
}: {
  handle: string | null;
  userId: string;
  maskedEmail: string | null;
  canReveal: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const [revealed, setRevealed] = useState<string | null | undefined>();
  const who = handle ? `@${handle}` : 'No page';
  if (revealed !== undefined)
    return (
      <>
        {who} · {revealed ?? 'No email'}
        <small className="ops-mute ops-revealed">
          Shown because you gave a reason. It is in the audit log.
        </small>
      </>
    );
  return (
    <>
      {who}
      {maskedEmail && (
        <>
          {' · '}
          <span className="ops-hid">{maskedEmail}</span>
          {canReveal && !asking && (
            <>
              {' '}
              <button
                type="button"
                className="ops-oreveal"
                onClick={() => setAsking(true)}
              >
                Reveal…
              </button>
            </>
          )}
        </>
      )}
      {asking && (
        <span className="ops-reveal-form">
          <ReasonAction
            startOpen
            open="Reveal…"
            field="Why do you need it?"
            hint="Your reason is recorded with your name."
            submit="Reveal for this visit"
            onSubmit={async (reason) => {
              const answer = await revealPersonEmail(userId, reason);
              if ('refused' in answer) return answer.refused;
              setRevealed(answer.email);
              setAsking(false);
              return null;
            }}
            onCancel={() => setAsking(false)}
            holdMidSend
          />
        </span>
      )}
    </>
  );
}
