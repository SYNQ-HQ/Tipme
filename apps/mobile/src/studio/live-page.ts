import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useRef } from 'react';
import {
  defaultStudioDocument,
  visibleLinks,
  type MyStudio,
} from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { usePanel } from '@/components/dashboard/use-panel';
import { useHears } from '~/pad/beside';
import type { Drawn } from './preview-payload';

const nothing = () => undefined;

/** The person's page as people see it now: what was last published, with their name, amounts and links. */
export function useLivePage(): Drawn | null {
  const { profile } = useRecipient();
  const studio = usePanel<MyStudio>('/v1/me/studio', { resync: false });
  const { data, failedStatus, reload } = studio;
  useHears('/dashboard/page', () => void reload());
  // Back from Design: what was published there shows here.
  const been = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (been.current) void reload();
      been.current = true;
    }, [reload]),
  );
  return useMemo(() => {
    // Not known yet. Design switched off, or unheard: the page everybody starts with.
    if (!data && failedStatus === null) return null;
    return {
      draft: data?.published ?? defaultStudioDocument(),
      profile,
      photoAccent: data?.photoAccent ?? null,
      preload: [],
      shownLinks: visibleLinks(profile.links ?? [], profile.plan ?? 'free', {
        adult: profile.adultLinks !== false,
      }),
      spots: [],
      go: null,
      onShown: nothing,
      studio: { images: data?.images ?? [], draftCover: null },
    };
  }, [data, failedStatus, profile]);
}
