import { useWindowDimensions } from 'react-native';
import { PagePicture } from './page-picture';
import type { Drawn } from './preview-payload';

/** The panel under it covers this much of its foot. */
const UNDER = 26;

/** The person's own page as the draft draws it, the width of the phone. */
export function LivePreview({ editor }: { editor: Drawn }) {
  const phone = useWindowDimensions();
  return (
    <PagePicture
      editor={editor}
      testID="studio-preview"
      label="Preview of your page"
      size={{
        w: phone.width,
        h: Math.round(Math.min(280, phone.height * 0.34)) + UNDER,
      }}
      low
      under={UNDER}
    />
  );
}
