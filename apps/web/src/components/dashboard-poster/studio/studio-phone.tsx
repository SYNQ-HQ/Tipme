'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { MyProfile, TipAmounts } from '@tipme/contracts';
import { ProPill } from '@/app/dashboard/studio/segmented';
import { StudioPreview } from '@/app/dashboard/studio/studio-preview';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import type { EditFromFrame } from '@/app/studio-preview/preview-message';
import { STANDARD_TIP_AMOUNTS } from '@/lib/tip-amounts';
import {
  LIVE_LINE,
  posterScreen,
  presetEdit,
  profileEdit,
  savedWords,
} from '@/lib/poster-studio';
import { apiFetch } from '@/lib/session-client';
import { formatNaira } from '@/lib/demo-amount';

/** The phone's bezel (12 each side) and room for its tilt and side buttons. */
const PHONE_EDGES = 2 * 12 + 16;
const AMOUNTS_PRO = 'Choosing your own amounts is part of TipMe Pro.';
const NOT_SAVED = 'We couldn’t save. Please try again.';
const FIELD_LABEL = {
  displayName: 'display name',
  role: 'what you do',
  bio: 'bio',
} as const;

/** Whether the person asked for less motion (read when it matters, never on the server). */
const reduced = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The phone (reference #/studio .ph, the screen's giant thing): the real page in the chosen style,
 * drawn by today's renderer from the draft (StudioPreview), with the check's spots. The name, what
 * you do, the bio and (Pro) the amounts are typed on it in place: the preview lays its own fields
 * over them and hands back what was typed, saved here through Settings' endpoints and rules. They
 * are the profile's, so they go live at once, and the line under the phone says so.
 */
export function StudioPhone({
  editor,
  setProfile,
  say,
  pressed,
}: {
  editor: StudioEditorModel;
  setProfile(profile: MyProfile): void;
  say(text: string): void;
  /** A new number each time a new look is published: the phone plays its wipe. */
  pressed: number;
}) {
  const {
    studio,
    profile,
    draft,
    photoAccent,
    wide,
    device,
    proStyle,
    style,
    coverFromPreview,
    onCoverFile,
    spots,
    go,
    onShown,
    preload,
  } = editor;
  const pro = profile.plan === 'pro';
  const amounts: TipAmounts = profile.tipAmounts ?? STANDARD_TIP_AMOUNTS;
  // The profile as it was when the frame's field was opened is not enough: a second save in a row
  // must compare with the first one's answer, so the latest is kept here.
  const latest = useRef(profile);
  useEffect(() => {
    latest.current = profile;
  }, [profile]);

  // The phone's screen for the column's room (its bezels and tilt aside): the page is drawn at
  // exactly that size, so nothing is scaled and its text stays sharp (owner, 13 Dec).
  const wrap = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState(() => posterScreen(Infinity));
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const measure = () => {
      const next = posterScreen(el.clientWidth - PHONE_EDGES);
      setScreen((last) =>
        last.w === next.w && last.h === next.h ? last : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The wipe across the phone after a new look is published (SCREENS §9), not under reduced motion.
  const [wipe, setWipe] = useState(0);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (pressed > 0 && !reduced()) setWipe(pressed);
  }, [pressed]);

  const saved = (next: MyProfile, words: string) => {
    latest.current = next;
    setProfile(next);
    say(words);
    // The check's facts (name, bio) come from the Studio's context: read again, as after a cover.
    void studio.refreshCover();
  };

  const onEdit = async (typed: EditFromFrame) => {
    if ('locked' in typed) return say(AMOUNTS_PRO);
    const now = latest.current;
    if (typed.field === 'amount') {
      if (typed.index === undefined) return;
      const edit = presetEdit(
        typed.text,
        typed.index,
        now.tipAmounts ?? amounts,
      );
      const minWords = formatNaira((now.tipAmounts ?? amounts).minMinor);
      if (edit.kind === 'keep') {
        if (edit.raised) say(`Your smallest tip is ${minWords}`);
        return;
      }
      const result = await apiFetch<MyProfile>('/v1/me/tip-amounts', {
        method: 'PUT',
        body: edit.body,
      });
      if (result.ok)
        saved(
          result.data,
          edit.raised
            ? `Raised to your smallest tip, ${minWords} · live now`
            : savedWords('amount'),
        );
      else
        say(
          result.code === 'PRO_REQUIRED'
            ? AMOUNTS_PRO
            : 'Use 1 to 4 different amounts, each at least your smallest tip.',
        );
      return;
    }
    const field = typed.field;
    const body = profileEdit(field, typed.text, now);
    if (!body) return;
    const result = await apiFetch<MyProfile>('/v1/me/profile', {
      method: 'PATCH',
      body,
    });
    if (result.ok) saved(result.data, savedWords(field));
    else
      say(
        result.fields?.includes(field)
          ? `Check the ${FIELD_LABEL[field]}.`
          : NOT_SAVED,
      );
  };

  // Desktop is the laptop; on a phone-sized screen there is only the phone.
  const desktop = wide && device === 'desktop';
  const frame = desktop ? 'desktop' : 'phone';
  return (
    <div ref={wrap} className="dpst-phwrap" data-device={frame}>
      <p
        className="pst-preview-pro"
        role="status"
        data-shown={proStyle || undefined}
      >
        {proStyle && (
          <>
            <ProPill />
            <span className="sr-only"> {style.name} comes with Pro.</span>
          </>
        )}
      </p>
      <div className="dpst-ph" data-device={frame}>
        <div className="dpst-phs">
          {!desktop && <span className="dpst-island" aria-hidden="true" />}
          <StudioPreview
            draft={draft}
            images={studio.images}
            profile={profile}
            draftCover={studio.draftCover}
            photoAccent={photoAccent}
            frame={desktop ? 'desktop' : 'poster'}
            screen={screen}
            {...(coverFromPreview ? { onCoverFile } : {})}
            spots={spots}
            go={go}
            onShown={onShown}
            preload={preload}
            edit={{ amounts: pro, onEdit: (typed) => void onEdit(typed) }}
          />
          {wipe > 0 && (
            <span
              key={wipe}
              className="dpst-wipe"
              aria-hidden="true"
              onAnimationEnd={() => setWipe(0)}
            />
          )}
        </div>
      </div>
      <p className="dpst-live-line">{LIVE_LINE}</p>
      {Boolean(profile.bio) && !profile.bioPublic && (
        <p className="dpst-mute dpst-hidden-bio">
          Your bio is hidden on your page.{' '}
          <Link href="/dashboard/settings#page">Show it in Settings</Link>
        </p>
      )}
    </div>
  );
}
