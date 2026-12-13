'use client';
import { usePathname } from 'next/navigation';
import { useState, type CSSProperties } from 'react';
import type { MyStudio } from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { previewCover } from '@/app/dashboard/studio/preview-cover';
import { editorFontFaces } from '@/app/dashboard/studio/editor-fonts';
import {
  useStudioEditor,
  useStudioRead,
} from '@/app/dashboard/studio/use-studio-editor';
import { STUDIO_PATH, studioChip } from '@/lib/poster-studio';
import { Chip } from '../chip';
import { Pill } from '../pill';
import { PosterSticker } from '../poster-sticker';
import { PosterToast } from '../withdraw/toast';
import { StudioBar } from './studio-bar';
import { CoverCard, ColourCard, ThanksCard } from './studio-cards';
import { StudioMore } from './studio-more';
import { StudioPhone } from './studio-phone';
// Today's editor sheet: the parts the poster keeps (style cards, templates, blocks, the check, the
// cover picker, the dialogs) are today's components and keep today's rules from it. The poster's
// own look is its .dpst sheet, linked by the dashboard layout.
import '@/app/dashboard/studio/studio-editor.css';

const MY_PAGE = '/dashboard/settings#page';

/**
 * The poster head (reference lhd on #/studio): chip, "Make it yours." and one sentence, with a
 * heart sticker. No giant number: the phone is this screen's giant thing (SCREENS §9).
 */
function StudioHead({ plan }: { plan: 'free' | 'pro' | undefined }) {
  return (
    <section className="dpst-hd" aria-labelledby="dpst-hi">
      <PosterSticker
        kind="heart"
        style={{ top: '6%', right: '5%', '--sr': '12deg' } as CSSProperties}
      />
      <div className="dp-rl">
        <Chip>{studioChip(plan)}</Chip>
      </div>
      <h1 id="dpst-hi" className="dp-hi dp-rl" tabIndex={-1}>
        Make it yours.
      </h1>
      <p className="dp-say dp-rl">
        Tap your <em>name, bio or amounts</em> on the phone and type. It changes
        as you go.
      </p>
    </section>
  );
}

/**
 * The poster Page Studio behind the dashboard_poster switch (reference every-screen.html #/studio,
 * lilac): the head, the phone you type on, Cover, Page colour and Your thank-you beside it, then
 * today's Style, Blocks and Check with the live preview. Presentation only: the draft, Publish,
 * undo, discard and the check come from useStudioEditor, the hook today's editor calls.
 *
 * Next keeps a visited route mounted but hidden (cacheComponents): off its own path it renders
 * nothing, so its Ctrl/Cmd+Z listener and toasts never act on another page, and coming back reads
 * the draft again.
 */
export function PosterStudio() {
  const path = usePathname();
  // Mounted afresh on each visit, so the draft is read again rather than kept from the last one.
  return path === STUDIO_PATH ? <PosterStudioOn /> : null;
}

function PosterStudioOn() {
  const { profile } = useRecipient();
  const { answer, read } = useStudioRead();
  return (
    <div className="dp dpst">
      <StudioHead plan={profile.plan} />
      {answer.state === 'loading' ? (
        <p className="dpst-wait" role="status">
          Loading Page Studio
        </p>
      ) : answer.state === 'failed' ? (
        // SCREENS §16 failed, as Tips': a black scene block, one white pill and a way to tell us.
        <section className="dp-failed" aria-labelledby="dpst-failed">
          <h2 id="dpst-failed">That didn’t load.</h2>
          <div className="dp-failed-acts">
            <Pill tone="white" onClick={() => void read()}>
              Try again
            </Pill>
          </div>
        </section>
      ) : answer.state === 'off' ? (
        <section className="dpst-card dpst-off" aria-labelledby="dpst-off">
          <h2 id="dpst-off" className="dpst-h2">
            Page Studio isn’t open yet
          </h2>
          <p className="dpst-mute">Your page stays as it is for now.</p>
          <div>
            <Pill tone="black" href={MY_PAGE}>
              Back to My page
            </Pill>
          </div>
        </section>
      ) : (
        <PosterStudioEditor initial={answer.studio} />
      )}
    </div>
  );
}

function PosterStudioEditor({ initial }: { initial: MyStudio }) {
  const editor = useStudioEditor(initial);
  const { setProfile } = useRecipient();
  const { studio, profile, draft, accentHex } = editor;
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null);
  const say = (text: string) =>
    setToast((last) => ({ text, n: (last?.n ?? 0) + 1 }));
  const cover = previewCover(studio.draftCover, profile);

  return (
    <>
      <style>{editorFontFaces()}</style>
      <StudioBar editor={editor} />
      <div className="dpst-grid">
        <div className="dpst-c5 dp-rs">
          <StudioPhone
            profile={profile}
            setProfile={setProfile}
            cover={cover}
            coverType={draft.cover}
            pageColour={accentHex}
            say={say}
          />
        </div>
        <div className="dpst-c7 dpst-col dp-rr">
          <CoverCard
            editor={editor}
            liveCover={cover}
            pageColour={accentHex}
            cover={{
              draftCover: studio.draftCover,
              liveHasPhoto: Boolean(profile.coverChoice?.hasPhoto),
              liveKey:
                profile.cover?.kind === 'photo' ? profile.cover.path : null,
              liveCoverChangedAt: studio.liveCoverChangedAt,
              upload: studio.cover.upload,
              remove: studio.cover.remove,
              keepLive: studio.cover.keepLive,
              busy: studio.coverBusy,
              handleRef: editor.coverPickerRef,
              onBusy: editor.setCoverPickerBusy,
            }}
          />
          <ColourCard editor={editor} say={say} />
          <ThanksCard profile={profile} setProfile={setProfile} say={say} />
        </div>
      </div>
      <StudioMore editor={editor} />
      {toast && (
        <PosterToast
          key={toast.n}
          text={toast.text}
          onDone={() => setToast(null)}
        />
      )}
    </>
  );
}
