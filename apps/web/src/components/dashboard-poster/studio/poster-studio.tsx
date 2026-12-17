'use client';
import { usePathname } from 'next/navigation';
import {
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import type { MyStudio } from '@tipme/contracts';
import {
  RecipientContext,
  useRecipient,
} from '@/components/account/recipient-context';
import { previewCover } from '@/app/dashboard/studio/preview-cover';
import { editorFontFaces } from '@/app/dashboard/studio/editor-fonts';
import { RadioGroup } from '@/app/dashboard/studio/segmented';
import { StudioEditorRoute } from '@/app/dashboard/studio/studio-editor';
import {
  useStudioEditor,
  useStudioRead,
} from '@/app/dashboard/studio/use-studio-editor';
import { STUDIO_PATH, headSentence, studioChip } from '@/lib/poster-studio';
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
// own look is its .dpsd sheet, linked by the dashboard layout.
import '@/app/dashboard/studio/studio-editor.css';

const MY_PAGE = '/dashboard/settings#page';

/**
 * The poster head (reference lhd on #/studio): chip, "Make it yours." and, once the phone is
 * there to tap, one sentence (never telling Free to tap amounts it can't choose), with a heart
 * sticker. No giant number: the phone is this screen's giant thing (SCREENS §9).
 */
function StudioHead({
  plan,
  ready,
}: {
  plan: 'free' | 'pro' | undefined;
  ready: boolean;
}) {
  const say = headSentence(plan);
  return (
    <section className="dpsd-hd" aria-labelledby="dpsd-hi">
      <PosterSticker
        kind="heart"
        style={{ top: '6%', right: '5%', '--sr': '12deg' } as CSSProperties}
      />
      <div className="dp-rl">
        <Chip>{studioChip()}</Chip>
      </div>
      <h1 id="dpsd-hi" className="dp-hi dp-rl" tabIndex={-1}>
        Make it yours.
      </h1>
      {ready && (
        <p className="dp-say dp-rl">
          {say.lead}
          <em>{say.em}</em>
          {say.tail}
        </p>
      )}
    </section>
  );
}

/**
 * The poster Page Studio behind the dashboard_poster switch (reference every-screen.html #/studio,
 * lilac): the head, the phone (the real page in the chosen style, typed on in place), and beside
 * it Cover, Page colour, Your thank-you, then today's Style, Blocks and Check. Presentation only:
 * the draft, Publish, undo, discard and the check come from useStudioEditor, the hook today's
 * editor calls. A login with only a business has no page and no poster frame: today's editor.
 *
 * Next keeps a visited route mounted but hidden (cacheComponents): off its own path it renders
 * nothing, so its Ctrl/Cmd+Z listener and toasts never act on another page, and coming back reads
 * the draft again.
 */
export function PosterStudio() {
  const path = usePathname();
  const recipient = useContext(RecipientContext);
  if (!recipient) return <StudioEditorRoute />;
  // Mounted afresh on each visit, so the draft is read again rather than kept from the last one.
  return path === STUDIO_PATH ? <PosterStudioOn /> : null;
}

function PosterStudioOn() {
  const { profile } = useRecipient();
  const { answer, read } = useStudioRead();
  return (
    <div className="dp dpsd">
      <StudioHead plan={profile.plan} ready={answer.state === 'ready'} />
      {answer.state === 'loading' ? (
        <p className="dpsd-wait" role="status">
          Loading Page Studio
        </p>
      ) : answer.state === 'failed' ? (
        // SCREENS §16 failed, as Tips': a black scene block, one white pill and a way to tell us.
        <section className="dp-failed" aria-labelledby="dpsd-failed">
          <h2 id="dpsd-failed">That didn’t load.</h2>
          <div className="dp-failed-acts">
            <Pill tone="white" onClick={() => void read()}>
              Try again
            </Pill>
          </div>
        </section>
      ) : answer.state === 'off' ? (
        <section className="dpsd-card dpsd-off" aria-labelledby="dpsd-off">
          <h2 id="dpsd-off" className="dpsd-h2">
            Page Studio isn’t open yet
          </h2>
          <p className="dpsd-mute">Your page stays as it is for now.</p>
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
  const { studio, profile, accentHex, wide, device, setDevice } = editor;
  const [toast, setToast] = useState<{ text: string; n: number } | null>(null);
  const say = (text: string) =>
    setToast((last) => ({ text, n: (last?.n ?? 0) + 1 }));
  const cover = previewCover(studio.draftCover, profile);
  // A new published look (the published version changed after the Studio opened): the phone
  // plays its wipe (SCREENS §9 moment).
  const [pressed, setPressed] = useState(0);
  const lastPublished = useRef(studio.published);
  useEffect(() => {
    if (studio.published === lastPublished.current) return;
    const was = lastPublished.current;
    lastPublished.current = studio.published;
    if (
      studio.published &&
      JSON.stringify(was) !== JSON.stringify(studio.published)
    )
      setPressed((n) => n + 1);
  }, [studio.published]);

  return (
    <>
      <style>{editorFontFaces()}</style>
      <StudioBar editor={editor} />
      <div className="dpsd-grid">
        <div
          className="dpsd-c5 dpsd-phcol dp-rs"
          data-device={wide ? device : 'phone'}
        >
          {wide && (
            <RadioGroup
              label="Preview size"
              items={(['phone', 'desktop'] as const).map((d) => ({
                value: d,
                key: d,
              }))}
              value={device}
              onChange={setDevice}
              className="dpsd-seg"
              itemClassName="dpsd-segb"
              render={(item) => (item.value === 'phone' ? 'Phone' : 'Desktop')}
            />
          )}
          <StudioPhone
            editor={editor}
            setProfile={setProfile}
            say={say}
            pressed={pressed}
          />
        </div>
        <div className="dpsd-c7 dpsd-col dp-rr">
          <CoverCard
            editor={editor}
            say={say}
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
          <StudioMore editor={editor} />
        </div>
      </div>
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
