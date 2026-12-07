// The editor preview's cover (spec 2026-12-07-studio-cover-upload §4.4, Preview). Plain TypeScript
// with relative imports, so its unit test runs in Node (test/studio-preview-cover.test.mjs).
import {
  resolveCover,
  type MyProfile,
  type ResolvedCover,
  type StudioDraftCover,
} from '@tipme/contracts';
import { OWN_LIVE_COVER, draftCoverBand } from '../../../lib/own-cover.ts';

/**
 * The cover the preview draws: the cover Publish would show.
 * - A draft photo: its own files, and only the renditions it lists (a cut that failed under load
 *   is never asked for).
 * - A draft removal: no photo; the cover the page would have without one (the chosen design or
 *   animation, else the automatic one), so each style draws its no-photo look.
 * - Otherwise the live cover. A photo comes from the public route only while the page is live and
 *   not paused (it answers 404 otherwise); then from the owner's own route, the band alone.
 */
export function previewCover(
  draftCover: StudioDraftCover,
  profile: Pick<
    MyProfile,
    'handle' | 'plan' | 'cover' | 'coverChoice' | 'pageState' | 'suspended'
  >,
): ResolvedCover | undefined {
  if (draftCover?.action === 'replace')
    return {
      kind: 'photo',
      path: draftCoverBand(draftCover.version),
      ...(draftCover.widths.length ? { widths: draftCover.widths } : {}),
      ...(draftCover.tallWidths.length ? { tall: draftCover.tallWidths } : {}),
    };
  if (draftCover?.action === 'remove') {
    const choice = profile.coverChoice;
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
  const servedPublicly = profile.pageState === 'live' && !profile.suspended;
  return servedPublicly ? cover : { kind: 'photo', path: OWN_LIVE_COVER };
}
