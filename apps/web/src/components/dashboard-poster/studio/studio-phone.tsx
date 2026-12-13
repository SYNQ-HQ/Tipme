'use client';
import {
  useState,
  type CSSProperties,
  type FocusEvent,
  type KeyboardEvent,
} from 'react';
import type {
  MyProfile,
  ResolvedCover,
  StudioCoverType,
  TipAmounts,
} from '@tipme/contracts';
import { AvatarImage } from '@/components/avatar';
import { ProfileCover } from '@/components/profile/cover';
import { hasAvatar } from '@/lib/avatar-source';
import { STANDARD_TIP_AMOUNTS } from '@/lib/tip-amounts';
import {
  presetEdit,
  profileEdit,
  startIndex,
  type PhoneField,
} from '@/lib/poster-studio';
import { apiFetch } from '@/lib/session-client';

/** Whole naira with en-NG grouping, as the reference's `toLocaleString('en-NG')`. */
const nairaDigits = (minor: string) =>
  Math.floor(Number(minor) / 100).toLocaleString('en-NG');

const AMOUNTS_PRO = 'Choosing your own amounts is part of TipMe Pro.';
const NOT_SAVED = 'We couldn’t save. Please try again.';
const FIELD_LABEL: Record<PhoneField, string> = {
  displayName: 'Display name',
  role: 'What you do',
  bio: 'Bio',
};
const SAVED: Record<PhoneField, string> = {
  displayName: 'Name saved',
  role: 'Saved',
  bio: 'Bio saved',
};

/**
 * The phone (reference #/studio .ph): the tip page as supporters meet it, where the name, what you
 * do, the bio and (on Pro) the amounts are typed in place and saved when you leave them, through
 * the same endpoints and rules as Settings. They are the profile's, not the Studio draft's, so
 * they go live at once (as the reference's "Name saved"). The cover and the page colour follow the
 * draft's choices at once.
 */
export function StudioPhone({
  profile,
  setProfile,
  cover,
  coverType,
  pageColour,
  say,
}: {
  profile: MyProfile;
  setProfile(profile: MyProfile): void;
  /** The cover Publish would show (previewCover), for Your cover. */
  cover: ResolvedCover | undefined;
  coverType: StudioCoverType;
  /** The draft's accent fill (the reference's --pc). */
  pageColour: string;
  /** A toast line. */
  say(text: string): void;
}) {
  // A field is drawn again (a new key) after each edit, so what it shows is always the saved text.
  const [round, setRound] = useState(0);
  const [busy, setBusy] = useState(false);
  const pro = profile.plan === 'pro';
  const amounts: TipAmounts = profile.tipAmounts ?? STANDARD_TIP_AMOUNTS;
  const on = startIndex(amounts);
  const goMinor = amounts.presetsMinor[on] ?? amounts.presetsMinor[0];
  const redraw = () => setRound((n) => n + 1);

  const saveField = async (field: PhoneField, text: string) => {
    const body = profileEdit(field, text, profile);
    if (!body) return redraw();
    setBusy(true);
    const result = await apiFetch<MyProfile>('/v1/me/profile', {
      method: 'PATCH',
      body,
    });
    setBusy(false);
    if (result.ok) {
      setProfile(result.data);
      say(SAVED[field]);
    } else
      say(
        result.fields?.includes(field)
          ? `Check the ${FIELD_LABEL[field].toLowerCase()}.`
          : NOT_SAVED,
      );
    redraw();
  };

  const saveAmount = async (index: number, text: string) => {
    const edit = presetEdit(text, index, amounts);
    const min = `₦${nairaDigits(amounts.minMinor)}`;
    if (edit.kind === 'keep') {
      if (edit.raised) say(`Your smallest tip is ${min}`);
      return redraw();
    }
    setBusy(true);
    const result = await apiFetch<MyProfile>('/v1/me/tip-amounts', {
      method: 'PUT',
      body: edit.body,
    });
    setBusy(false);
    if (result.ok) {
      setProfile(result.data);
      say(edit.raised ? `Raised to your smallest tip, ${min}` : 'Amount saved');
    } else
      say(
        result.code === 'PRO_REQUIRED'
          ? AMOUNTS_PRO
          : 'Use 1 to 4 different amounts, each at least your smallest tip.',
      );
    redraw();
  };

  // Enter leaves a one-line field (the reference's keydown), which saves it.
  const enterLeaves = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.blur();
    }
  };
  const text = (event: FocusEvent<HTMLElement>) =>
    event.currentTarget.textContent ?? '';

  const first = (profile.displayName.trim().charAt(0) || '?').toUpperCase();
  return (
    <div className="dpst-ph" aria-busy={busy || undefined}>
      <div
        className="dpst-phs"
        style={{ '--pc': pageColour } as CSSProperties}
        data-cover={coverType}
      >
        <div className="dpst-cover" aria-hidden="true">
          {coverType === 'yours' && cover ? (
            <ProfileCover cover={cover} />
          ) : (
            <span className="dpst-me">me</span>
          )}
        </div>
        <div className="dpst-pcard">
          <span className="dpst-pav" aria-hidden="true">
            {hasAvatar(profile.avatarPath) ? (
              <AvatarImage
                src={profile.avatarPath}
                name={profile.displayName}
                width={78}
                height={78}
                sizes="78px"
              />
            ) : (
              first
            )}
          </span>
          <div
            key={`name-${round}`}
            className="dpst-ed dpst-nm"
            contentEditable="plaintext-only"
            suppressContentEditableWarning
            spellCheck={false}
            role="textbox"
            aria-label="Display name"
            onKeyDown={enterLeaves}
            onBlur={(event) => void saveField('displayName', text(event))}
          >
            {profile.displayName}
          </div>
          <div
            key={`role-${round}`}
            className="dpst-ed dpst-wh"
            contentEditable="plaintext-only"
            suppressContentEditableWarning
            spellCheck={false}
            role="textbox"
            aria-label="What you do"
            data-ph="What you do"
            onKeyDown={enterLeaves}
            onBlur={(event) => void saveField('role', text(event))}
          >
            {profile.role ?? ''}
          </div>
          <div
            key={`bio-${round}`}
            className="dpst-ed dpst-bio"
            contentEditable="plaintext-only"
            suppressContentEditableWarning
            role="textbox"
            aria-multiline="true"
            aria-label="Bio"
            data-ph="Add a short bio"
            onBlur={(event) => void saveField('bio', text(event))}
          >
            {profile.bio ?? ''}
          </div>
          <div className="dpst-pchips">
            {amounts.presetsMinor.map((minor, i) =>
              pro ? (
                <span
                  key={`${i}-${minor}-${round}`}
                  className="dpst-pch dpst-money"
                  data-on={i === on || undefined}
                >
                  ₦
                  <span
                    className="dpst-ed dpst-num"
                    contentEditable="plaintext-only"
                    suppressContentEditableWarning
                    inputMode="numeric"
                    role="textbox"
                    aria-label={`Suggested amount ${i + 1}`}
                    onKeyDown={enterLeaves}
                    onBlur={(event) => void saveAmount(i, text(event))}
                  >
                    {nairaDigits(minor)}
                  </span>
                </span>
              ) : (
                // Free pages show the standard amounts: a tap says choosing them is Pro.
                <button
                  key={`${i}-${minor}`}
                  type="button"
                  className="dpst-pch dpst-money"
                  data-on={i === on || undefined}
                  aria-label={`Suggested amount ${i + 1}, ₦${nairaDigits(minor)}. ${AMOUNTS_PRO}`}
                  onClick={() => say(AMOUNTS_PRO)}
                >
                  ₦{nairaDigits(minor)}
                </button>
              ),
            )}
            <span className="dpst-pch">Custom</span>
          </div>
          <div className="dpst-pmsg">Add a message, reason or your name</div>
          <div className="dpst-pgo">
            Send a{' '}
            <span className="dpst-money">
              ₦{goMinor ? nairaDigits(goMinor) : ''}
            </span>{' '}
            tip
          </div>
          <small className="dpst-pay">You pay exactly this</small>
        </div>
      </div>
    </div>
  );
}
