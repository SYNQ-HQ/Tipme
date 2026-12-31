import { useState } from 'react';
import { qrFileName } from '@/lib/poster-qr';
import type { QrModel } from '~/swaps/app/dashboard/qr/use-qr';
import { say } from '~/ui/toast';
import { keptWords, saveSvg } from './files';

/** The code as a file a print shop can use at any size. Null: a Pro design is a picture, and has none. */
export function useShopFile(model: QrModel) {
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (saving) return;
    setSaving(true);
    const how = await saveSvg(
      model.printSvg(),
      qrFileName(model.profile.handle, model.target, 'svg'),
    );
    setSaving(false);
    const kept = keptWords(how);
    if (kept) say(kept);
    if (how === 'failed') say('We couldn’t make the file. Please try again.');
  };
  return model.design ? null : { saving, save };
}
