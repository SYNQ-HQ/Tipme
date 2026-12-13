'use client';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  CLASSIC_PURPLE,
  COVER_ANIMATIONS,
  fixedAccent,
  THANKS_LINE_LIMIT,
  THANKS_STYLES,
  firstNameOf,
  hasLink,
  cleanThanksLine,
  shownThanks,
  studioTokens,
  type MyProfile,
  type ResolvedCover,
  type ThanksStyle,
  type TipAmounts,
} from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { ProfileCover } from '@/components/profile/cover';
import {
  StudioCoverPicker,
  type CoverPickerProps,
} from '@/app/dashboard/studio/cover-picker';
import { ICONS, RadioGroup } from '@/app/dashboard/studio/segmented';
import {
  accentNote,
  coverHasPhoto,
  coverNeedsFraming,
  selectedAccent,
  withAccent,
  withCover,
} from '@/app/dashboard/studio/style-tab-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { classicTokens } from '@/components/studio-styles/classic-tokens';
import { formatNaira } from '@/lib/demo-amount';
import { STANDARD_TIP_AMOUNTS } from '@/lib/tip-amounts';
import {
  coverPickBody,
  coverPicks,
  coverSwatches,
  coverSwatchesFrom,
  coverThumbs,
  pageColourChoices,
  selectedCoverKey,
  type CoverPick,
  savedWords,
  startIndex,
  thanksBody,
  thanksLocked,
  type CoverSwatches,
} from '@/lib/poster-studio';
import { apiFetch } from '@/lib/session-client';

const STYLE_NAMES: Record<ThanksStyle, string> = {
  paper: 'Paper',
  violet: 'Violet',
  night: 'Night',
};
// Settings' words (Make it yours), so both say the same.
const LINE_ERROR = 'Keep it to 140 characters, with no links.';
const PRO_ERROR = 'Card styles and your signature are part of TipMe Pro.';
const NOT_SAVED = 'We couldn’t save. Please try again.';

/** The reference's lock chip ("🔒 Pro"), on a part that is Pro-only today. */
export function ProLock() {
  return (
    <span className="dpst-lock">
      {ICONS.lock}
      Pro
    </span>
  );
}

/** A card on the right of the phone (reference .card with an .h2). */
function Card({
  title,
  titleId,
  extra,
  children,
}: {
  title: string;
  titleId: string;
  extra?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="dpst-card" aria-labelledby={titleId}>
      <h2 className="dpst-h2">
        <span id={titleId}>{title}</span>
        {extra}
      </h2>
      {children}
    </section>
  );
}

/** Shakes the pressed element (reference .shake), not under reduced motion. */
function shake(el: HTMLElement) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  el.classList.remove('dpst-shake');
  void el.offsetWidth;
  el.classList.add('dpst-shake');
}

/** A pick's thumbnail: the cover itself, drawn still. */
const pickCover = (pick: CoverPick): ResolvedCover =>
  pick.kind === 'design'
    ? {
        kind: 'design',
        design: pick.design,
        ...(pick.colour ? { colour: pick.colour } : {}),
      }
    : { kind: 'animated', animation: pick.animation, play: 'still' };

const FREE_ANIMATIONS = COVER_ANIMATIONS.filter((a) => !a.pro).map(
  (a) => a.name,
);
/** Settings › My page's words for a Pro animation on Free. */
const animationPro = (name: string) =>
  `${name} comes with Pro. Free includes ${FREE_ANIMATIONS.slice(0, -1).join(', ')} and ${FREE_ANIMATIONS.at(-1)}.`;
/** A choice moved through with the arrow keys saves once it rests. */
const PICK_SETTLE_MS = 450;

/**
 * Cover (reference .covers): the draft's cover types (Your cover, Gradient, Plain, as the style
 * offers them), then the reference's eight sample covers and today's animated covers (owner,
 * 13 Dec). The types are the draft's, as today. A sample or an animated cover is today's cover
 * choice (`PUT /v1/me/cover-design`, as Settings › My page saves it): it shows as Your cover, so
 * the draft's cover becomes Your cover. A photo beats any design, so with one in play the photo's
 * removal becomes the draft (Publish takes it off). Only the Pro animations are locked on Free,
 * as in Settings. Your cover opens today's cover photo picker under it.
 */
export function CoverCard({
  editor,
  say,
  cover,
  liveCover,
  pageColour,
}: {
  editor: StudioEditorModel;
  say(text: string): void;
  cover: CoverPickerProps;
  /** The cover Publish would show, for the Your cover thumbnail. */
  liveCover: ResolvedCover | undefined;
  pageColour: string;
}) {
  const id = useId();
  const { draft, readOnly, studio, photoAccent, plan } = editor;
  const { profile, setProfile } = useRecipient();
  const notice = studio.check.notices.find((n) => n.rule === 'cover-photo');
  const photoInPlay = coverHasPhoto(cover.draftCover, cover.liveHasPhoto);
  const picks = coverPicks(plan);
  // A pick on its way: shown chosen at once, saved once the arrow keys rest.
  const [picking, setPicking] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const latest = useRef({ photoInPlay, remove: cover.remove, studio });
  useEffect(() => {
    latest.current = { photoInPlay, remove: cover.remove, studio };
  });
  const selected =
    picking ?? selectedCoverKey(draft.cover, profile.coverChoice, photoInPlay);

  const save = async (pick: CoverPick) => {
    const result = await apiFetch<MyProfile>('/v1/me/cover-design', {
      method: 'PUT',
      body: coverPickBody(pick),
    });
    if (!result.ok) {
      setPicking(null);
      say(
        result.code === 'COVER_DESIGN_PRO_REQUIRED'
          ? pick.kind === 'animation'
            ? animationPro(pick.name)
            : 'This cover is part of TipMe Pro.'
          : NOT_SAVED,
      );
      return;
    }
    setProfile(result.data);
    const now = latest.current;
    if (now.photoInPlay) {
      // The photo comes off at Publish; until then the live page keeps it.
      await now.remove();
      say(`${pick.name} chosen. Publish to replace your photo.`);
    } else {
      say(`${pick.name} saved · live now`);
      // The check's facts (the cover kind) follow the saved cover.
      void now.studio.refreshCover();
    }
    setPicking(null);
  };

  const choose = (next: string) => {
    const pick = picks.find((p) => p.key === next);
    clearTimeout(timer.current);
    if (!pick) {
      setPicking(null);
      editor.setCoverChoice(next as typeof draft.cover);
      studio.change(withCover(draft, next as typeof draft.cover));
      return;
    }
    setPicking(pick.key);
    if (draft.cover !== 'yours') {
      editor.setCoverChoice('yours');
      studio.change(withCover(draft, 'yours'));
    }
    timer.current = setTimeout(() => void save(pick), PICK_SETTLE_MS);
  };

  const locked = (event: MouseEvent<HTMLElement>) => {
    const el = (event.target as HTMLElement).closest<HTMLElement>(
      '[role="radio"][aria-disabled="true"]',
    );
    if (!el || readOnly) return;
    const pick = picks.find((p) => p.name === el.getAttribute('aria-label'));
    if (!pick) return;
    shake(el);
    say(animationPro(pick.name));
  };

  // Gradient and Plain as the style draws them (its cover tokens), when the tokens carry them.
  const swatches: CoverSwatches =
    draft.style === 'classic'
      ? coverSwatchesFrom(
          classicTokens(
            studioTokens('classic', draft.accent, photoAccent).light,
            'light',
            draft.accent === null,
          ),
        )
      : coverSwatches(draft.style, draft.accent, photoAccent);
  const artStyle = (value: string): CSSProperties =>
    ({
      '--pc': pageColour,
      ...(value === 'plain'
        ? { background: swatches.plain }
        : value === 'gradient' && swatches.gradient
          ? { background: swatches.gradient }
          : {}),
    }) as CSSProperties;
  const types = coverThumbs(draft.style);
  return (
    <Card title="Cover" titleId={`${id}-cover`}>
      <div onClickCapture={locked}>
        <RadioGroup<string>
          labelledBy={`${id}-cover`}
          items={[
            ...types.map((c) => ({
              value: c.value as string,
              key: c.value,
              label: c.label,
            })),
            ...picks.map((p) => ({
              value: p.key,
              key: p.key,
              label: p.name,
              disabled: p.locked,
            })),
          ]}
          value={selected}
          readOnly={readOnly}
          onChange={choose}
          className="dpst-covers"
          itemClassName="dpst-cv"
          render={(item) => {
            const pick = picks.find((p) => p.key === item.value);
            return (
              <>
                <span
                  className="dpst-cv-art"
                  data-cover={pick ? pick.kind : item.value}
                  style={pick ? undefined : artStyle(item.value)}
                  aria-hidden="true"
                >
                  {pick ? (
                    <ProfileCover cover={pickCover(pick)} sizes="160px" />
                  ) : item.value === 'yours' && liveCover ? (
                    <ProfileCover cover={liveCover} />
                  ) : null}
                </span>
                <span className="dpst-cv-name" aria-hidden="true">
                  {pick?.locked && ICONS.lock}
                  {item.label}
                </span>
              </>
            );
          }}
        />
      </div>
      {draft.cover === 'yours' && (
        <StudioCoverPicker
          {...cover}
          nudge={coverNeedsFraming(draft, studio.coverFraming)}
          readOnly={readOnly}
        />
      )}
      {notice && <span className="dpst-mute">{notice.message}</span>}
      <p className="dpst-serif">
        TipMe checks every change, so your page stays readable on every phone.
      </p>
    </Card>
  );
}

/**
 * Page colour (reference .swatches): today's accent swatches for the draft's style. Only "From
 * your photo" is Pro (it keeps today's lock); a press on it says why.
 */
export function ColourCard({
  editor,
  say,
}: {
  editor: StudioEditorModel;
  say(text: string): void;
}) {
  const id = useId();
  const { draft, plan, readOnly, studio, photoAccent } = editor;
  const hasAvatar = studio.context.hasAvatar;
  const choices = pageColourChoices(draft.style, plan, hasAvatar);
  const note = accentNote(draft, { plan, hasAvatar, photoAccent });
  // The check's readability findings about the colour (SCREENS §9: "That colour makes your name
  // hard to read"), in the check's own words.
  const unreadable = studio.check.issues.filter((i) => i.at.row === 'accent');
  const locked = (event: MouseEvent<HTMLElement>) => {
    const el = (event.target as HTMLElement).closest<HTMLElement>(
      '[role="radio"][aria-disabled="true"]',
    );
    if (!el || readOnly) return;
    shake(el);
    if (note) say(note);
  };
  return (
    <Card title="Page colour" titleId={`${id}-colour`}>
      <div onClickCapture={locked}>
        <RadioGroup
          labelledBy={`${id}-colour`}
          items={choices.map((c) => ({
            value: c.value,
            key: c.value ?? 'tipme-purple',
            label: c.name,
            disabled: c.disabled,
            ...(c.value === 'photo' && note
              ? { describedBy: `${id}-note` }
              : {}),
          }))}
          value={selectedAccent(draft)}
          readOnly={readOnly}
          onChange={(accent) => studio.change(withAccent(draft, accent))}
          className="dpst-swatches"
          itemClassName="dpst-sw"
          render={(item, checked) => {
            const c = choices.find((x) => x.value === item.value)!;
            return (
              <span
                className="dpst-sw-dot"
                data-photo={c.fill === null || undefined}
                style={
                  c.fill
                    ? {
                        background: c.fill,
                        // The check in the accent's own label colour (Amber's is dark), as today.
                        color:
                          c.value === null
                            ? CLASSIC_PURPLE.light.label
                            : c.value === 'photo'
                              ? '#ffffff'
                              : fixedAccent(c.value).light.label,
                      }
                    : undefined
                }
              >
                {checked
                  ? ICONS.check(18)
                  : c.disabled && c.fill === null
                    ? ICONS.lock
                    : null}
              </span>
            );
          }}
        />
      </div>
      {note && (
        <span id={`${id}-note`} className="dpst-mute">
          {note}
        </span>
      )}
      <div role="status" className="dpst-unreadable">
        {unreadable.map((issue) => (
          <p
            key={`${issue.rule}-${issue.message}`}
            className="dpst-hint"
            data-bad
          >
            {issue.message}
          </p>
        ))}
      </div>
    </Card>
  );
}

/** Today in Lagos, as the reference's receipt date ("13 Dec 2026"). */
const receiptDate = () =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lagos',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date());

const naira = formatNaira;

/**
 * Your thank-you (reference: line, Paper/Violet/Night, and two clipped papers: the thank-you card
 * and the supporter's receipt). Saved through today's PUT /v1/me/thanks with today's rules: the
 * line on any plan, the card style and signature on Pro (Violet and Night carry the lock on Free).
 * Like Settings, it goes live at once; it is not part of the Studio draft.
 */
export function ThanksCard({
  profile,
  setProfile,
  say,
}: {
  profile: MyProfile;
  setProfile(profile: MyProfile): void;
  say(text: string): void;
}) {
  const id = useId();
  const stored = profile.thanks;
  const [line, setLine] = useState(stored?.line ?? '');
  const [error, setError] = useState('');
  // A line saved elsewhere (Settings, another tab) comes in, unless this field is being typed in.
  const [base, setBase] = useState(stored?.line ?? '');
  const [typing, setTyping] = useState(false);
  if ((stored?.line ?? '') !== base) {
    setBase(stored?.line ?? '');
    if (!typing) setLine(stored?.line ?? '');
  }
  if (!stored) return null;
  const plan = profile.plan;
  const pro = plan === 'pro';
  const style: ThanksStyle = pro ? stored.style : 'paper';

  const save = async (next: {
    line?: string;
    style?: ThanksStyle;
    signed?: boolean;
  }) => {
    const nextLine = next.line ?? line;
    const cleaned = cleanThanksLine(nextLine);
    if (Array.from(cleaned).length > THANKS_LINE_LIMIT || hasLink(cleaned)) {
      setError(LINE_ERROR);
      return;
    }
    setError('');
    const body = thanksBody(
      plan,
      nextLine,
      next.style ?? stored.style,
      next.signed ?? stored.signed,
    );
    if (
      body.line === stored.line &&
      (body.style ?? stored.style) === stored.style &&
      (body.signed ?? stored.signed) === stored.signed
    )
      return;
    const result = await apiFetch<MyProfile>('/v1/me/thanks', {
      method: 'PUT',
      body,
    });
    if (result.ok) {
      setProfile(result.data);
      setLine(result.data.thanks?.line ?? '');
      say(savedWords('thanks'));
      return;
    }
    if (result.code === 'THANKS_PRO_REQUIRED') {
      // The page left Pro while this was open: show it as it is now.
      const fresh = await apiFetch<MyProfile>('/v1/me/profile');
      if (fresh.ok) setProfile(fresh.data);
      say(PRO_ERROR);
      return;
    }
    if (result.fields?.includes('line')) setError(LINE_ERROR);
    else say(NOT_SAVED);
  };

  const slip = shownThanks({
    line: cleanThanksLine(line) || null,
    style,
    signed: stored.signed,
    plan,
    displayName: profile.displayName,
  });
  const amounts: TipAmounts = profile.tipAmounts ?? STANDARD_TIP_AMOUNTS;
  const shownMinor =
    amounts.presetsMinor[startIndex(amounts)] ?? amounts.presetsMinor[0];

  return (
    <Card title="Your thank-you" titleId={`${id}-ty`}>
      <div className="dpst-field">
        <label htmlFor={`${id}-line`}>Your thank-you line</label>
        <input
          id={`${id}-line`}
          className="dpst-inp"
          maxLength={THANKS_LINE_LIMIT}
          value={line}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-hint`}
          onChange={(event) => {
            setLine(event.target.value);
            setError('');
          }}
          onFocus={() => setTyping(true)}
          onBlur={() => {
            setTyping(false);
            void save({ line });
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
        <span
          id={`${id}-hint`}
          className="dpst-hint"
          data-bad={error ? true : undefined}
          role={error ? 'alert' : undefined}
        >
          {error || 'Supporters read it on their receipt right after paying.'}
        </span>
      </div>
      <div
        onClickCapture={(event) => {
          const el = (event.target as HTMLElement).closest<HTMLElement>(
            '[role="radio"][aria-disabled="true"]',
          );
          if (!el) return;
          shake(el);
          say(PRO_ERROR);
        }}
      >
        <RadioGroup
          label="Card style"
          items={THANKS_STYLES.map((value) => ({
            value,
            key: value,
            disabled: thanksLocked(plan, value),
          }))}
          value={style}
          onChange={(value) => void save({ style: value })}
          className="dpst-seg"
          itemClassName="dpst-segb"
          render={(item) => (
            <>
              {STYLE_NAMES[item.value]}
              {item.disabled && <ProLock />}
            </>
          )}
        />
      </div>
      {pro && (
        <label className="dpst-check" htmlFor={`${id}-signed`}>
          <input
            id={`${id}-signed`}
            type="checkbox"
            checked={stored.signed}
            onChange={(event) => void save({ signed: event.target.checked })}
          />
          <span>Sign it “{firstNameOf(profile.displayName)}”</span>
        </label>
      )}
      <div className="dpst-papers">
        <div className="dpst-paperc">
          <span className="dpst-mute">What supporters see after tipping</span>
          <div
            className="dp-paper dpst-tycard"
            data-style={slip?.style ?? 'paper'}
          >
            <small>{profile.displayName} got your tip.</small>
            {slip ? (
              <q>{slip.line}</q>
            ) : (
              <span className="dpst-tyempty">
                Without a line, the receipt shows only this heading.
              </span>
            )}
            {slip?.signature && <small>— {slip.signature}</small>}
          </div>
        </div>
        <div className="dpst-paperc">
          <span className="dpst-mute">Their receipt</span>
          <div className="dp-paper dpst-rcpt">
            <div>
              <span>TipMe receipt</span>
              <span>{receiptDate()}</span>
            </div>
            <b className="dpst-money">{shownMinor ? naira(shownMinor) : ''}</b>
            <div>
              <span>To</span>
              <span>@{profile.handle}</span>
            </div>
            <div>
              <span>You paid</span>
              <span className="dpst-money">
                {shownMinor ? naira(shownMinor) : ''}
              </span>
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
