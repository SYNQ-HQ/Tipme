'use client';
import { useEffect, useState } from 'react';
import { logoToSend } from '@/lib/logo-to-send';
import type { PickerOutcome } from '@/lib/photo-errors';
import { forgetAddress, pictureAddress } from '@/lib/picture-address';

/**
 * A logo chosen for something that isn't made yet (batch 45, approved 31 Dec 2026): kept with the
 * form, and sent once there is a business or an organisation to have it.
 */
export function useNewLogo() {
  const [chosen, setChosen] = useState<{ file: Blob; url: string } | null>(
    null,
  );
  useEffect(
    () => () => {
      if (chosen) forgetAddress(chosen.url);
    },
    [chosen],
  );
  const save = async (picture: Blob): Promise<PickerOutcome> => {
    const ready = await logoToSend(picture);
    if (!ready.ok) return ready;
    setChosen({ file: ready.file, url: pictureAddress(ready.file) });
    return { ok: true };
  };
  return {
    file: chosen?.file ?? null,
    url: chosen?.url ?? null,
    save,
    remove: () => setChosen(null),
  };
}
export type NewLogo = ReturnType<typeof useNewLogo>;
