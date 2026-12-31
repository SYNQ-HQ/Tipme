'use client';
import { BusinessLogoTile } from '@/components/business/business-logo-tile';
import { ImagePicker } from '@/components/image-picker/image-picker';
import type { NewLogo } from '@/lib/use-new-logo';

/**
 * The logo at the top of a form that makes a business or an organisation (batch 45, approved 31 Dec
 * 2026). It is only offered: today's picker and its checks, and nothing is sent until the form is.
 */
export function NewLogoField({
  name,
  logo,
  disabled,
}: {
  name: string;
  logo: NewLogo;
  disabled: boolean;
}) {
  return (
    <div className="dr-stu__picker dr-pics__pick dr-newlogo" data-photo="">
      <ImagePicker
        kind="logo"
        keepAlpha
        hasImage={logo.url !== null}
        chooseLabel="Add a logo"
        tile={
          logo.url ? (
            <BusinessLogoTile
              name={name}
              src={logo.url}
              className="image-picker__logo"
            />
          ) : (
            <svg
              viewBox="0 0 24 24"
              width="26"
              height="26"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <rect x="3.5" y="4.5" width="17" height="15" rx="3" />
              <circle cx="9" cy="10" r="1.6" />
              <path d="M4 17l5-4 3.5 3 3-2.5 4.5 4" />
            </svg>
          )
        }
        limits="If you like. JPEG, PNG or WebP, up to 5 MB"
        onSave={logo.save}
        remove={{ label: 'Remove logo', onRemove: logo.remove }}
        disabled={disabled}
      />
    </div>
  );
}
