'use client';
import { AvatarImage } from '@/components/avatar';
import { hasAvatar } from '@/lib/avatar-source';

/** Someone's picture in a circle, or the first letter of their name. Their name is always beside it. */
export function PubFace({
  src,
  name,
  size,
  eager = false,
}: {
  src?: string | null | undefined;
  name: string;
  /** Its width in CSS pixels; the sheet draws it at the same size (`--face`). */
  size: number;
  eager?: boolean;
}) {
  return (
    <span className="pub-face" aria-hidden="true">
      {src && hasAvatar(src) ? (
        <AvatarImage
          className="pub-face__img"
          src={src}
          name={name}
          width={size * 2}
          height={size * 2}
          sizes={`${size}px`}
          priority={eager}
        />
      ) : (
        Array.from(name)[0]?.toUpperCase()
      )}
    </span>
  );
}
