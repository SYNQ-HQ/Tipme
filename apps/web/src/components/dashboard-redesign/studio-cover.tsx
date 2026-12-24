'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  COVER_ANIMATIONS,
  COVER_COLOURS,
  type CoverMotion,
  type MyProfile,
  type StudioCoverType,
} from '@tipme/contracts';
import { StudioCoverPicker } from '@/app/dashboard/studio/cover-picker';
import {
  coverChoices,
  coverHasPhoto,
  coverNeedsFraming,
  withCover,
} from '@/app/dashboard/studio/style-tab-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { useRecipient } from '@/components/account/recipient-context';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { ProfileCover } from '@/components/profile/cover';
import {
  automaticLabel,
  choiceBody,
  draftFromChoice,
  draftPreview,
  takesColours,
  type CoverDraft,
} from '@/lib/cover-choice';
import {
  HEART_COVERS,
  PICTURES_FIRST,
  PICTURE_COVERS,
  coverKey,
  coverSaid,
  movingHint,
  movingLocked,
} from '@/lib/redesign-studio';
import { apiFetch } from '@/lib/session-client';

type Say = (words: string) => void;
/** A few quick changes (a cover, then its colour) are saved once they rest. */
const SETTLE_MS = 450;

/**
 * One of TipMe's own covers. Today's server keeps these with the profile, not the draft
 * (`PUT /v1/me/cover-design`), so one is saved, and shows, as soon as it is chosen; the screen says
 * so. A photo covers any of them, so with one in play its removal joins the draft. Kept by the
 * screen, not the Cover part, so looking at another part never drops a choice.
 */
export function useCoverPick(editor: StudioEditorModel, say: Say) {
  const { profile, setProfile } = useRecipient();
  const { plan, draft, studio } = editor;
  const pro = plan === 'pro';
  const photo = coverHasPhoto(
    studio.draftCover,
    Boolean(profile.coverChoice?.hasPhoto),
  );
  const [picking, setPicking] = useState<CoverDraft | null>(null);
  const waiting = useRef<CoverDraft | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const round = useRef(0);

  const save = async () => {
    const chosen = waiting.current;
    if (!chosen) return;
    waiting.current = null;
    const mine = round.current;
    const result = await apiFetch<MyProfile>('/v1/me/cover-design', {
      method: 'PUT',
      body: choiceBody(chosen, pro),
    });
    // Another was chosen meanwhile: its own save says how it went.
    if (mine !== round.current) return;
    if (!result.ok) {
      setPicking(null);
      say(
        result.code === 'COVER_DESIGN_PRO_REQUIRED'
          ? 'That cover comes with Pro.'
          : 'We couldn’t save that cover. Please try again.',
      );
      return;
    }
    setProfile(result.data);
    const now = latest.current;
    if (now.photo && (await now.remove()) === false) {
      setPicking(null);
      say('We couldn’t take your photo off. Please try again.');
      return;
    }
    say(
      coverSaid(chosen, {
        photo: now.photo,
        publishedCover: now.publishedCover,
        live: now.live,
      }),
    );
    if (!now.photo) void now.refresh();
    if (mine === round.current) setPicking(null);
  };
  const now = {
    save,
    photo,
    remove: studio.cover.remove,
    refresh: studio.refreshCover,
    publishedCover: studio.published?.cover ?? ('yours' as StudioCoverType),
    live: profile.pageState === 'live',
  };
  const latest = useRef(now);
  useEffect(() => {
    latest.current = now;
  });
  // Leaving the screen saves a choice still resting.
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      void latest.current.save();
    },
    [],
  );

  const setType = (cover: StudioCoverType) => {
    editor.setCoverChoice(cover);
    if (draft.cover !== cover)
      studio.update((doc) =>
        doc.cover === cover ? doc : withCover(doc, cover),
      );
  };
  const chosen = picking ?? draftFromChoice(profile.coverChoice, pro);
  return {
    chosen,
    /** The chosen tile. While one is on its way it already looks chosen. */
    key: coverKey(draft.cover, chosen, photo && !picking),
    photo,
    choose(next: CoverDraft) {
      if (studio.coverBusy) return;
      setType('yours');
      round.current += 1;
      waiting.current = next;
      setPicking(next);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(
        () => void latest.current.save(),
        SETTLE_MS,
      );
    },
    setType,
  };
}
export type CoverPick = ReturnType<typeof useCoverPick>;

/** Cover: your own photo first, then Gradient or Plain, then TipMe's covers. */
export function StudioCover({
  editor,
  pick,
  say,
}: {
  editor: StudioEditorModel;
  pick: CoverPick;
  say: Say;
}) {
  const { draft, plan, readOnly, studio, profile } = editor;
  const { chosen, key } = pick;
  const pro = plan === 'pro';
  const [all, setAll] = useState(
    () =>
      PICTURE_COVERS.findIndex((d) => d.id === chosen.design) >= PICTURES_FIRST,
  );
  const more = useRef<HTMLDivElement>(null);
  const hint = movingHint(
    key.startsWith('moving:') ? chosen.animation : null,
    plan,
  );
  const motion: CoverMotion = chosen.motion ?? 'once';

  const art = (look: CoverDraft) => (
    <ProfileCover
      cover={draftPreview(look, profile.handle, profile.plan)}
      sizes="120px"
    />
  );
  const design = (id: string): CoverDraft => ({
    design: id,
    colour: chosen.colour,
  });
  const moving = (id: string): CoverDraft => ({
    design: null,
    colour: chosen.colour,
    animation: id,
    motion: pro ? motion : 'once',
    animationColour: pro ? (chosen.animationColour ?? null) : null,
  });
  const auto: CoverDraft = { design: null, colour: chosen.colour };
  const pictures = all
    ? PICTURE_COVERS
    : PICTURE_COVERS.slice(0, PICTURES_FIRST);

  return (
    <>
      <h2>Cover</h2>
      <p className="dr-hint">
        The wide picture at the top of your page. Your own photo works best.
      </p>
      <div
        className="dr-stu__picker"
        data-photo={pick.photo || undefined}
        data-chosen={key === 'photo' || undefined}
      >
        <StudioCoverPicker
          draftCover={studio.draftCover}
          liveHasPhoto={Boolean(profile.coverChoice?.hasPhoto)}
          liveKey={profile.cover?.kind === 'photo' ? profile.cover.path : null}
          liveCoverChangedAt={studio.liveCoverChangedAt}
          upload={async (picture, framing) => {
            const outcome = await studio.cover.upload(picture, framing);
            // A photo sent from here is the cover, whatever was chosen before.
            if (outcome.ok) pick.setType('yours');
            return outcome;
          }}
          remove={studio.cover.remove}
          keepLive={studio.cover.keepLive}
          busy={studio.coverBusy}
          handleRef={editor.coverPickerRef}
          onBusy={editor.setCoverPickerBusy}
          nudge={coverNeedsFraming(draft, studio.coverFraming)}
          readOnly={readOnly}
        />
        {pick.photo && draft.cover !== 'yours' && (
          <button
            type="button"
            className="dr-btn dr-btn--quiet dr-btn--small"
            onClick={() => pick.setType('yours')}
          >
            Use your photo
          </button>
        )}
      </div>

      <h3 className="dr-seth">Simple</h3>
      <Tiles label="Simple">
        {coverChoices(draft.style)
          .filter((c) => c.value !== 'yours')
          .map((c) => (
            <Tile
              key={c.value}
              name={c.label}
              on={key === c.value}
              onClick={() => pick.setType(c.value)}
            >
              <span
                className="dr-stu__simple"
                data-kind={c.value}
                style={{ ['--c' as string]: editor.accentHex }}
              />
            </Tile>
          ))}
      </Tiles>

      <h3 className="dr-seth">From TipMe</h3>
      <p className="dr-hint">
        These are saved as soon as you pick one. Everything else waits until you
        publish.
      </p>
      <h4 className="dr-stu__h">Moving</h4>
      <Tiles label="Moving">
        {COVER_ANIMATIONS.map((a) => {
          const locked = a.pro && !pro;
          return (
            <Tile
              key={a.id}
              name={a.name}
              on={key === `moving:${a.id}`}
              locked={locked}
              onClick={() =>
                locked ? say(movingLocked(a.name)) : pick.choose(moving(a.id))
              }
            >
              {art(moving(a.id))}
            </Tile>
          );
        })}
      </Tiles>
      {hint && <p className="dr-hint">{hint}</p>}
      {pro && key.startsWith('moving:') && (
        <div className="dr-box">
          <b>How it plays</b>
          <div className="dr-seg" role="group" aria-label="How it plays">
            {(
              [
                ['loop', 'Slow loop'],
                ['once', 'Plays once'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={motion === value}
                onClick={() => pick.choose({ ...chosen, motion: value })}
              >
                {label}
              </button>
            ))}
          </div>
          <b>Colour</b>
          <Colours
            value={chosen.animationColour ?? null}
            own
            onChange={(colour) =>
              pick.choose({ ...chosen, animationColour: colour })
            }
          />
        </div>
      )}

      <h4 className="dr-stu__h">Pictures</h4>
      <Tiles label="Pictures" boxRef={more}>
        {pictures.map((d) => (
          <Tile
            key={d.id}
            name={d.name}
            on={key === `design:${d.id}`}
            onClick={() => pick.choose(design(d.id))}
          >
            {art(design(d.id))}
          </Tile>
        ))}
      </Tiles>
      {!all && (
        <button
          type="button"
          className="dr-btn dr-btn--quiet dr-btn--small"
          onClick={() => {
            setAll(true);
            // This button goes: on to the first of the new ones.
            requestAnimationFrame(() =>
              more.current
                ?.querySelectorAll('button')
                [PICTURES_FIRST]?.focus({ preventScroll: true }),
            );
          }}
        >
          Show all {PICTURE_COVERS.length}
        </button>
      )}

      <h4 className="dr-stu__h">Hearts</h4>
      <Tiles label="Hearts">
        <Tile
          name="TipMe picks"
          on={key === 'auto'}
          onClick={() => pick.choose(auto)}
        >
          {art(auto)}
        </Tile>
        {HEART_COVERS.map((d) => (
          <Tile
            key={d.id}
            name={d.name}
            on={key === `design:${d.id}`}
            onClick={() => pick.choose(design(d.id))}
          >
            {art(design(d.id))}
          </Tile>
        ))}
      </Tiles>
      {key === 'auto' && (
        <p className="dr-hint">Now: {automaticLabel(profile.handle)}</p>
      )}
      {key.startsWith('design:') && takesColours(chosen.design) && (
        <div className="dr-box">
          <b>Colour</b>
          <Colours
            value={chosen.colour}
            onChange={(colour) =>
              pick.choose({ ...chosen, colour: colour ?? chosen.colour })
            }
          />
        </div>
      )}
    </>
  );
}

const Tiles = ({
  label,
  boxRef,
  children,
}: {
  label: string;
  boxRef?: React.Ref<HTMLDivElement>;
  children: ReactNode;
}) => (
  <div
    ref={boxRef}
    className="dr-stu__tiles dr-stu__tiles--cover"
    role="group"
    aria-label={label}
  >
    {children}
  </div>
);

function Tile({
  name,
  on,
  locked = false,
  onClick,
  children,
}: {
  name: string;
  on: boolean;
  locked?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="dr-stu__tile"
      aria-pressed={on}
      aria-disabled={locked || undefined}
      onClick={() => {
        if (!on) onClick();
      }}
    >
      <i aria-hidden="true">
        {children}
        {locked && (
          <em>
            <NavIcon name="lock" />
          </em>
        )}
      </i>
      {name}
      {locked && <span className="sr-only">, comes with Pro</span>}
    </button>
  );
}

function Colours({
  value,
  own = false,
  onChange,
}: {
  value: string | null;
  /** A moving cover's own colours can be kept. */
  own?: boolean;
  onChange: (colour: string | null) => void;
}) {
  return (
    <div className="dr-stu__colours" role="group" aria-label="Colour">
      {own && (
        <button
          type="button"
          className="dr-stu__colour"
          aria-pressed={value === null}
          onClick={() => onChange(null)}
        >
          <span className="dr-stu__photo">Its own</span>
        </button>
      )}
      {COVER_COLOURS.map((colour) => (
        <button
          key={colour.id}
          type="button"
          className="dr-stu__colour"
          aria-label={colour.name}
          aria-pressed={value === colour.id}
          onClick={() => onChange(colour.id)}
        >
          <span className="dr-stu__dot" style={{ background: colour.base }} />
        </button>
      ))}
    </div>
  );
}
