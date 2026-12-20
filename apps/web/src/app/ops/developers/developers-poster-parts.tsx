'use client';
import { Slip } from '@tipme/ui';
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
