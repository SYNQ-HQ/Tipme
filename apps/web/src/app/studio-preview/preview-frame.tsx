'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  DESIGN_CHECK_VERSION,
  STUDIO_STYLE_IDS,
  resolveCover,
  resolveStudio,
  studioTokens,
} from '@tipme/contracts';
import { AppreciationForm } from '@/components/appreciation-form';
import { ProfileCover } from '@/components/profile/cover';
import { RecipientIdentity } from '@/components/profile/recipient-card';
import { ReportPage } from '@/components/report-page';
import { renderStyled } from '@/components/studio-styles/style-page';
import { StyleSheet } from '@/components/studio-styles/style-sheets';
import { templateViewFor, tipWordsFor } from '@/lib/public-studio';
import {
  PREVIEW_GO,
  PREVIEW_MARKS,
  PREVIEW_READY,
  PREVIEW_SHOW,
  coverFileMessage,
  editMessage,
  editedProfile,
  isPreviewMessage,
  lockedMessage,
  showsEdit,
  showsCoverChange,
  shownMessage,
  type PreviewPayload,
  type PreviewSpot,
  type Typing,
} from './preview-message';
import { CoverChange } from './cover-change';
import { EditLayer } from './edit-layer';
import { SpotMarks } from './spot-marks';

/** The Lagos date, as the server reads a draft's events. */
const lagosToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos' }).format(
    new Date(),
  );

/**
 * The editor's live preview (styles spec §10.1): the person's page drawn by the real renderer
 * (`renderStyled`, the dispatcher the public page uses) from the draft the editor posts here. It
 * is its own document in a frame, so each style's layout follows the preview's width (phone or
 * desktop), not the editor's, and only the chosen style's sheet and fonts load in it. It is a
 * picture: inert, with nothing to focus or press but one thing, and it takes messages only from
 * its own origin's parent window. That one thing, when the editor asks for it (`changeCover`), is
 * a file input over the cover box (spec 2026-12-07-studio-cover-upload §4.4): the photo chosen
 * there goes to the editor, which opens its cover picker on it.
 */
export function PreviewFrame() {
  const [payload, setPayload] = useState<PreviewPayload | null>(null);
  // The design check's spots and the last "Show me" (design 2026-12-01-studio-check-spots).
  const [marks, setMarks] = useState<{
    spots: PreviewSpot[];
    scale: number;
  }>({ spots: [], scale: 1 });
  const [go, setGo] = useState<{ spot: PreviewSpot; round: number } | null>(
    null,
  );
  // The text field being typed in on the page (poster Studio): the page draws it as you go. A new
  // draft from the editor (another field's save) leaves it alone.
  const [typing, setTyping] = useState<Typing>(null);
  const editVersion = useMemo(() => [payload, typing], [payload, typing]);
  useEffect(() => {
    const origin = window.location.origin;
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== window.parent) return;
      if (!isPreviewMessage(event.data)) return;
      const data = event.data;
      if (data.type === PREVIEW_SHOW) setPayload(data.payload);
      else if (data.type === PREVIEW_MARKS)
        setMarks({ spots: data.spots, scale: data.scale });
      else if (data.type === PREVIEW_GO)
        setGo((last) => ({ spot: data.spot, round: (last?.round ?? 0) + 1 }));
    };
    window.addEventListener('message', onMessage);
    // Opened on its own (no editor around it), it posts to itself and shows nothing.
    window.parent.postMessage({ type: PREVIEW_READY }, origin);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  if (!payload) return null;

  const { images, photoAccent, paymentMode } = payload;
  const editing = showsEdit(payload) && payload.edit ? payload.edit : null;
  // Editing in place: an empty what-you-do or bio is drawn as its placeholder in its own line,
  // and what is being typed is drawn as you go (reference #/studio).
  const edited = editing
    ? editedProfile(payload.profile, editing, typing)
    : { profile: payload.profile, placeholders: [] };
  const profile = edited.profile;
  const document = resolveStudio(payload.document, lagosToday());
  const style = document.style;
  // A template's Tip wording and row labels, only while the draft shows the template's style
  // (§8.1, §8.2): one view for both, so they can't disagree (ruling P-11).
  const view = templateViewFor({ document }, profile);
  const tipWords = tipWordsFor(view);
  const firstName = profile.displayName.split(/\s+/)[0] ?? profile.displayName;
  const cover =
    profile.cover ??
    resolveCover({
      handle: profile.handle,
      coverPath: null,
      coverDesign: null,
      coverColour: null,
    });
  const styled = renderStyled({
    ...(view ? { rowLabels: view.rows } : {}),
    // Blocks and gallery photos tagged for the marks, and empty blocks kept in place.
    spots: true,
    studio: {
      document,
      images,
      palette: studioTokens(style, document.accent, photoAccent),
      checkVersion: DESIGN_CHECK_VERSION,
    },
    profile,
    coverArt: <ProfileCover cover={cover} priority />,
    // Classic keeps TipMe's identity block (the new styles draw their own).
    identity: <RecipientIdentity profile={profile} firstName={firstName} />,
    tipBlock: (
      <AppreciationForm
        surface="profile"
        paymentMode={paymentMode}
        recipient={firstName}
        handle={profile.handle}
        {...(profile.tipAmounts ? { tipAmounts: profile.tipAmounts } : {})}
        // Classic's tip form is today's: no skin.
        {...(style === 'classic' ? {} : { skin: style })}
        {...(tipWords ? { tipWords } : {})}
      />
    ),
    footer: (
      <footer className="profile-foot">
        <div className="profile-foot__quiet">
          <ReportPage handle={profile.handle} />
          <Link href="/legal/privacy">Privacy</Link>
          <Link href="/legal/terms">Terms</Link>
        </div>
      </footer>
    ),
  });
  return (
    <div className="studio-preview-doc" inert data-style={style}>
      {style === 'classic' ? (
        styled
      ) : (
        <main id="main" tabIndex={-1} className="studio-main">
          {styled}
        </main>
      )}
      {/* Sheets the editor asked for ahead of use (templates §13): each renders nothing. */}
      {STUDIO_STYLE_IDS.filter(
        (id) => Array.isArray(payload.preload) && payload.preload.includes(id),
      ).map((id) => (
        <StyleSheet key={id} styleId={id} />
      ))}
      <SpotMarks
        spots={marks.spots}
        scale={marks.scale}
        go={go}
        version={payload}
        // The editor's panel says what happened (and the editor stops re-sending the press).
        onShown={(spot, found) =>
          window.parent.postMessage(
            shownMessage(spot, found),
            window.location.origin,
          )
        }
      />
      {editing && (
        <EditLayer
          version={editVersion}
          k={marks.scale > 0 ? Math.min(4, 1 / marks.scale) : 1}
          amounts={editing.amounts}
          stored={{
            displayName: payload.profile.displayName,
            role: payload.profile.role ?? '',
            bio: payload.profile.bio ?? '',
          }}
          placeholders={edited.placeholders}
          onTyping={(field, text) =>
            setTyping(text === null ? null : { field, text })
          }
          onEdit={(field, text, index) =>
            window.parent.postMessage(
              editMessage(field, text, index),
              window.location.origin,
            )
          }
          onLocked={() =>
            window.parent.postMessage(lockedMessage(), window.location.origin)
          }
        />
      )}
      {showsCoverChange(payload) && (
        <CoverChange
          version={payload}
          k={marks.scale > 0 ? Math.min(4, 1 / marks.scale) : 1}
          onFile={(file) =>
            window.parent.postMessage(
              coverFileMessage(file),
              window.location.origin,
            )
          }
        />
      )}
    </div>
  );
}
