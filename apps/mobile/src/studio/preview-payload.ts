import { useMemo } from 'react';
import type { PublicProfile } from '@tipme/contracts';
import { previewCover } from '@/app/dashboard/studio/preview-cover';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import type { PreviewPayload } from '@/app/studio-preview/preview-message';
import { usePaymentMode } from '@/components/payment-mode-context';
import { apiUrl } from '@/lib/session-client';

/** Today in Lagos, as the server reads a draft's events. */
export const lagosToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(
    new Date(),
  );

/** What a preview is drawn from: the editor has it, and so has a page as it is live (live-page.ios.ts). */
export type Drawn = Pick<
  StudioEditorModel,
  | 'draft'
  | 'profile'
  | 'photoAccent'
  | 'preload'
  | 'shownLinks'
  | 'spots'
  | 'go'
  | 'onShown'
> & { studio: Pick<StudioEditorModel['studio'], 'images' | 'draftCover'> };

/** What the preview draws: the draft on the person's page as visitors get it (studio-preview.tsx). */
export function usePreviewPayload(editor: Drawn): PreviewPayload {
  const paymentMode = usePaymentMode();
  const { draft, profile, photoAccent, preload } = editor;
  const { images, draftCover } = editor.studio;
  return useMemo(() => {
    const cover = previewCover(draftCover, profile);
    const shown: PublicProfile = {
      handle: profile.handle,
      displayName: profile.displayName,
      plan: profile.plan ?? 'free',
      acceptingTips: true,
      ...(profile.role ? { role: profile.role } : {}),
      ...(profile.avatarPath ? { avatarPath: profile.avatarPath } : {}),
      ...(profile.bioPublic && profile.bio ? { bio: profile.bio } : {}),
      ...(profile.links ? { links: profile.links } : {}),
      ...(cover ? { cover } : {}),
      ...(profile.tipAmounts ? { tipAmounts: profile.tipAmounts } : {}),
    };
    return {
      document: draft,
      profile: shown,
      images: Object.fromEntries(
        images.map((i) => [
          i.imageId,
          { path: apiUrl(i.path), width: i.width, height: i.height },
        ]),
      ),
      photoAccent,
      paymentMode,
      ...(preload.length ? { preload: [...preload] } : {}),
    };
  }, [draft, images, profile, draftCover, photoAccent, paymentMode, preload]);
}
