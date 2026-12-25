// The editor preview's cover (spec 2026-12-07-studio-cover-upload §4.4, Preview). Plain TypeScript
// with relative imports, so its unit test runs in Node (test/studio-preview-cover.test.mjs).
import {
  resolveCover,
  type MyProfile,
  type ResolvedCover,
  type StudioDraftCover,
} from '@tipme/contracts';
import { draftCoverBand, liveCoverBand } from '../../../lib/own-cover.ts';

/**
 * The cover the preview draws: the cover Publish would show.
 * - A draft photo: its own files, and only the renditions it lists (a cut that failed under load
 *   is never asked for).
 * - One of TipMe's own covers, waiting for Publish: that cover, as the page's plan shows it.
 * - A draft removal: no photo; the cover the page would have without one (the chosen design or
 *   animation, else the automatic one), so each style draws its no-photo look.
 * - Otherwise the live cover. A photo comes from the owner's own route at its version, with its
 *   renditions and tall crops, whatever the page's state: the public route answers 404 while the
 *   page isn't live or is paused, and a page that isn't live must still show its phone framing.
 */
export function previewCover(
  draftCover: StudioDraftCover,
  profile: Pick<MyProfile, 'handle' | 'plan' | 'cover' | 'coverChoice'>,
): ResolvedCover | undefined {
  if (draftCover?.action === 'replace')
    return {
      kind: 'photo',
      path: draftCoverBand(draftCover.version),
      ...(draftCover.widths.length ? { widths: draftCover.widths } : {}),
      ...(draftCover.tallWidths.length ? { tall: draftCover.tallWidths } : {}),
    };
  if (draftCover) {
    const choice =
      draftCover.action === 'design' ? draftCover.choice : profile.coverChoice;
    return resolveCover({
      handle: profile.handle,
      coverPath: null,
      coverDesign: choice?.design ?? null,
      coverColour: choice?.colour ?? null,
      coverAnimation: choice?.animation ?? null,
      coverMotion: choice?.motion ?? null,
      ...(profile.plan ? { plan: profile.plan } : {}),
    });
  }
  const cover = profile.cover;
  if (cover?.kind !== 'photo') return cover;
  // The API's cover path carries its version: `/v1/covers/<page>/<version>.webp`.
  const version = /^\/v1\/covers\/[0-9a-f-]+\/(\d+)\.webp$/.exec(
    cover.path,
  )?.[1];
  if (!version) return cover;
  return {
    kind: 'photo',
    path: liveCoverBand(Number(version)),
    ...(cover.widths?.length ? { widths: cover.widths } : {}),
    ...(cover.tall?.length ? { tall: cover.tall } : {}),
  };
}
