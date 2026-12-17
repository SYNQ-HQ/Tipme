'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  MyProfile,
  PhotoAccentFailed,
  PhotoAccentValues,
  PublicProfile,
  StudioDocument,
  StudioDraftCover,
  StudioImage,
  StudioStyleId,
} from '@tipme/contracts';
import { usePaymentMode } from '@/components/payment-mode-context';
import { apiUrl } from '@/lib/session-client';
import {
  PREVIEW_READY,
  PREVIEW_SHOW,
  PREVIEW_SHOWN,
  coverFileFrom,
  editFrom,
  goMessage,
  isPreviewMessage,
  marksMessage,
  type EditFromFrame,
  type PreviewMessage,
  type PreviewPayload,
  type PreviewSpot,
  type SpotFound,
} from '../../studio-preview/preview-message';
import { previewCover } from './preview-cover';

export type PreviewDevice = 'phone' | 'desktop';

const NO_SHEETS: readonly StudioStyleId[] = [];
/** The poster phone's screen before its column is measured: the reference's (350 less 2 × 12). */
const POSTER_DEFAULT = { w: 326, h: 706 };

/** The page sizes the preview draws (CSS px), before it is scaled into its frame. */
export const PREVIEW_PAGE: Record<PreviewDevice, { w: number; h: number }> = {
  phone: { w: 390, h: 650 },
  desktop: { w: 1280, h: 800 },
};

/**
 * The live preview (styles spec §10.1): the person's real page, drawn by the real renderer in its
 * own document (/studio-preview, in a frame) from the draft being edited, so each style's layout
 * follows the preview's width and only that style's sheet and fonts load. `frame` is the canvas's
 * size: 'small' is the phone tab's 174 × 290 phone (r22, padding 6), 'phone' the desktop's
 * 312 × 520 (r40, padding 10), 'desktop' a 1280 px page scaled to the room it has. 'poster' is
 * the poster Studio's phone: the page drawn at `screen`'s own size, unscaled, so its text stays
 * sharp; the poster draws the phone around it.
 *
 * The design check's spots are marked on the page with their numbers, and "Show me" (`go`, a new
 * `round` each press) brings the frame into view and the spot into the frame's (design
 * 2026-12-01-studio-check-spots).
 */
export function StudioPreview({
  draft,
  images,
  profile,
  draftCover = null,
  photoAccent,
  frame,
  onCoverFile,
  spots = [],
  go = null,
  onShown,
  preload = NO_SHEETS,
  edit,
  screen,
}: {
  draft: StudioDocument;
  images: StudioImage[];
  profile: MyProfile;
  /** The Studio's draft cover: the preview draws the cover Publish would show (`previewCover`). */
  draftCover?: StudioDraftCover;
  photoAccent: PhotoAccentValues | PhotoAccentFailed | null;
  frame: 'small' | 'phone' | 'desktop' | 'poster';
  /** The poster phone's screen (CSS px, whole pixels): the page's own size there. */
  screen?: { w: number; h: number };
  /**
   * A photo chosen on the preview's cover (spec 2026-12-07-studio-cover-upload §4.4). Given, the
   * frame puts a file input over its cover box; without it the preview is a picture only.
   */
  onCoverFile?(file: File): void;
  spots?: PreviewSpot[];
  go?: { spot: PreviewSpot; round: number } | null;
  /** The frame's answer to "Show me": shown, shown by its block, or not on the page. */
  onShown?(spot: PreviewSpot, found: SpotFound): void;
  /** Style sheets the frame loads ahead of use (the Templates section's two, templates §13). */
  preload?: readonly StudioStyleId[];
  /**
   * Typing in place on the preview (the poster Studio): given, the frame lays its fields over the
   * name, what you do, the bio and the amounts (`amounts`: whether they can be chosen) and hands
   * back what was typed. Without it, today's preview is unchanged.
   */
  edit?: { amounts: boolean; onEdit(edit: EditFromFrame): void };
}) {
  const paymentMode = usePaymentMode();
  const iframe = useRef<HTMLIFrameElement>(null);
  const room = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const poster = frame === 'poster' ? (screen ?? POSTER_DEFAULT) : null;
  const page =
    poster ?? PREVIEW_PAGE[frame === 'desktop' ? 'desktop' : 'phone'];
  const shownWidth = poster
    ? poster.w
    : frame === 'small'
      ? 174
      : frame === 'phone'
        ? 312
        : width;
  const scale = poster ? 1 : shownWidth > 0 ? shownWidth / page.w : 0;

  useEffect(() => {
    if (frame !== 'desktop') return;
    const el = room.current;
    if (!el) return;
    const measure = () => setWidth(Math.min(el.clientWidth, page.w));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [frame, page.w]);

  const changeCover = Boolean(onCoverFile);
  const editAmounts = edit ? edit.amounts : null;
  // The frame is reachable while it holds a control of its own: the cover input or the fields.
  const reachable = changeCover || editAmounts !== null;
  const payload = useMemo<PreviewPayload>(() => {
    const cover = previewCover(draftCover, profile);
    const shown: PublicProfile = {
      handle: profile.handle,
      displayName: profile.displayName,
      plan: profile.plan ?? 'free',
      acceptingTips: true,
      ...(profile.role ? { role: profile.role } : {}),
      ...(profile.avatarPath ? { avatarPath: profile.avatarPath } : {}),
      ...(profile.bioPublic && profile.bio ? { bio: profile.bio } : {}),
      ...(profile.links ? { links: profile.links } : {}),
      ...(cover ? { cover } : {}),
      ...(profile.tipAmounts ? { tipAmounts: profile.tipAmounts } : {}),
    };
    return {
      document: draft,
      profile: shown,
      images: Object.fromEntries(
        images.map((i) => [
          i.imageId,
          { path: apiUrl(i.path), width: i.width, height: i.height },
        ]),
      ),
      photoAccent,
      paymentMode,
      ...(preload.length ? { preload: [...preload] } : {}),
      ...(changeCover ? { changeCover: true } : {}),
      ...(editAmounts !== null
        ? {
            edit: {
              amounts: editAmounts,
              bioHidden: Boolean(profile.bio) && !profile.bioPublic,
            },
          }
        : {}),
    };
  }, [
    draft,
    images,
    profile,
    draftCover,
    photoAccent,
    paymentMode,
    preload,
    changeCover,
    editAmounts,
  ]);

  // The frame says when it is ready; every change after that is posted as it happens.
  const latest = useRef(payload);
  useEffect(() => {
    latest.current = payload;
    const target = iframe.current?.contentWindow;
    target?.postMessage(
      { type: PREVIEW_SHOW, payload } satisfies PreviewMessage,
      window.location.origin,
    );
  }, [payload]);
  // The spots, posted when they or the frame's scale change (the check re-runs on every edit).
  const spotsKey = JSON.stringify(spots);
  const marks = useMemo(
    () => marksMessage(JSON.parse(spotsKey) as PreviewSpot[], scale || 1),
    [spotsKey, scale],
  );
  const latestMarks = useRef(marks);
  useEffect(() => {
    latestMarks.current = marks;
    iframe.current?.contentWindow?.postMessage(marks, window.location.origin);
  }, [marks]);
  // "Show me": only a press made while this frame is on screen (a frame drawn later, on another
  // tab, doesn't replay the last one).
  const shownRound = useRef(go?.round ?? 0);
  // A press the frame hasn't answered: sent again when a frame still loading says it's ready.
  const unanswered = useRef<PreviewSpot | null>(null);
  useEffect(() => {
    if (!go || go.round === shownRound.current) return;
    shownRound.current = go.round;
    unanswered.current = go.spot;
    const reduce = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    room.current?.scrollIntoView({
      block: 'nearest',
      behavior: reduce ? 'instant' : 'smooth',
    });
    iframe.current?.contentWindow?.postMessage(
      goMessage(go.spot),
      window.location.origin,
    );
  }, [go]);
  const answer = useRef(onShown);
  const coverFile = useRef(onCoverFile);
  const onEdit = useRef(edit?.onEdit);
  useEffect(() => {
    answer.current = onShown;
    coverFile.current = onCoverFile;
    onEdit.current = edit?.onEdit;
  });
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const target = iframe.current?.contentWindow;
      // A photo chosen on the preview's cover: only from this frame, on this origin, a File.
      const file = coverFileFrom(event, target, window.location.origin);
      if (file) {
        coverFile.current?.(file);
        return;
      }
      // Typed in place on the preview: only from this frame, on this origin.
      const typed = editFrom(event, target, window.location.origin);
      if (typed) {
        onEdit.current?.(typed);
        return;
      }
      if (
        !target ||
        event.source !== target ||
        event.origin !== window.location.origin ||
        !isPreviewMessage(event.data)
      )
        return;
      if (event.data.type === PREVIEW_SHOWN) {
        unanswered.current = null;
        answer.current?.(event.data.spot, event.data.found);
        return;
      }
      if (event.data.type !== PREVIEW_READY) return;
      target.postMessage(
        {
          type: PREVIEW_SHOW,
          payload: latest.current,
        } satisfies PreviewMessage,
        window.location.origin,
      );
      target.postMessage(latestMarks.current, window.location.origin);
      if (unanswered.current)
        target.postMessage(
          goMessage(unanswered.current),
          window.location.origin,
        );
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  return (
    <div
      ref={room}
      className="pst-frame"
      data-frame={frame}
      style={{ ['--pst-scale' as string]: String(scale) }}
    >
      {/* The frame is a picture of the page: hidden from screen readers, which read this instead.
          With the cover's file input in it, the frame is reachable (its page stays inert, so the
          input is all a reader or the Tab key finds there). */}
      {!reachable && <p className="sr-only">Preview of your page</p>}
      <div
        className="pst-frame__screen"
        style={{
          width: shownWidth || undefined,
          height: scale ? page.h * scale : undefined,
        }}
      >
        <iframe
          ref={iframe}
          className="pst-frame__page"
          src="/studio-preview"
          title="Preview of your page"
          {...(reachable ? {} : { 'aria-hidden': true, tabIndex: -1 })}
          width={page.w}
          height={page.h}
          // The poster phone draws the page at its own size: no transform, so text stays sharp.
          style={poster ? undefined : { transform: `scale(${scale})` }}
        />
      </div>
    </div>
  );
}
