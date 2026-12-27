/* eslint-disable @next/next/no-html-link-for-pages -- leaving the editor is a full load, as it always was */
'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import type { MyStudio, StudioIssue } from '@tipme/contracts';
import { editorFontFaces } from '@/app/dashboard/studio/editor-fonts';
import {
  RELOAD_FAILED,
  staleBannerWords,
} from '@/app/dashboard/studio/studio-editor-model';
import { StudioPreview } from '@/app/dashboard/studio/studio-preview';
import { undoButtonName } from '@/app/dashboard/studio/undo-stack';
import {
  useStudioEditor,
  useStudioRead,
  type StudioEditorModel,
} from '@/app/dashboard/studio/use-studio-editor';
import { RecipientContext } from '@/components/account/recipient-context';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { PRO } from '@/lib/dashboard-nav';
import {
  PARTS,
  statusWords,
  studioScreen,
  type Part,
} from '@/lib/redesign-studio';
import { Bone, LoadFailedCard } from './parts';
import { StudioBlocks } from './studio-block-list';
import { StudioCheck } from './studio-check';
import { StudioCover, useCoverPick } from './studio-cover';
import { StudioLook } from './studio-look';
import { StudioSheets } from './studio-sheets';
import { Toast, useToast } from './toast';
import { useWide } from './use-wide';
// The editor's own sheet: the preview, the block forms and the cover picker keep their rules from it.
import '@/app/dashboard/studio/studio-editor.css';

const PATH = '/dashboard/studio';
const MY_PAGE = '/dashboard/settings#page';

/**
 * Design my page (approved on the review board, 24 Dec 2026): Look, Cover, Blocks and Check beside a
 * live preview. The draft, the check, Publish, Discard and undo are the editor's own
 * (useStudioEditor, as today's two editors use it); only the drawing is new. Name, bio, links,
 * amounts and the thank-you are changed in Settings alone.
 */
export function StudioRedesign({
  today,
}: {
  /** What a login with no page (only a business) keeps. */
  today: ReactNode;
}) {
  const hasPage = useContext(RecipientContext) !== null;
  // Next keeps a page you left hidden in the document: draw nothing behind another screen, and read
  // the draft again on coming back.
  const here = usePathname() === PATH;
  return !hasPage ? today : here ? <Studio /> : null;
}

const Title = () => (
  <>
    <a className="dr-setback" href={MY_PAGE}>
      <NavIcon name="chev" />
      My page
    </a>
    <div className="dr-title">
      <h1>Design my page</h1>
    </div>
  </>
);

function Studio() {
  const { answer, read } = useStudioRead();
  if (answer.state === 'ready') return <Editor initial={answer.studio} />;
  return (
    <>
      <Title />
      {answer.state === 'loading' ? (
        <div className="dr-stu" role="status">
          <span className="sr-only">Loading your design</span>
          <div className="dr-panel dr-stu__wait">
            <Bone height={26} width="40%" />
            <Bone height={90} />
            <Bone height={44} />
            <Bone height={90} />
          </div>
          <div className="dr-stu__see">
            <Bone height={560} width="min(360px, 100%)" />
          </div>
        </div>
      ) : answer.state === 'failed' ? (
        <LoadFailedCard onRetry={read} />
      ) : (
        <section className="dr-panel dr-setnarrow">
          <h2>This isn’t open yet</h2>
          <p className="dr-hint">Your page stays as it is for now.</p>
          <a className="dr-btn dr-btn--black" href={MY_PAGE}>
            Back to My page
          </a>
        </section>
      )}
    </>
  );
}

function Editor({ initial }: { initial: MyStudio }) {
  // Cover is its own part here; the editor keeps it with the styles.
  const [cover, setCover] = useState(false);
  const editor = useStudioEditor(initial, {
    onShowCover: () => setCover(true),
  });
  const {
    studio,
    readOnly,
    canUndo,
    published,
    profile,
    lapse,
    count,
    device,
    canDiscard,
    // Taken out here, as the linter asks: a ref is only ever read on a press.
    publishRef,
    bannerRef,
  } = editor;
  const { text, say } = useToast();
  const wide = useWide();
  const pick = useCoverPick(editor, say);
  const [done, setDone] = useState(false);

  const part: Part =
    editor.tab === 'style' ? (cover ? 'cover' : 'look') : editor.tab;
  const show = (next: Part) => {
    setCover(next === 'cover');
    editor.setTab(next === 'look' || next === 'cover' ? 'style' : next);
  };
  /** A fix that needs the person: the styles, or a block's form. */
  const input = (issue: StudioIssue, fixId: string) => {
    setCover(false);
    editor.input(issue, fixId);
  };

  const discardOff = editor.bar.discardOff || pick.resting;
  // Nothing new to put on the page: Publish waits, as Discard does.
  const publishOff =
    readOnly || studio.coverBusy || pick.resting || !canDiscard;
  return (
    <>
      <style>{editorFontFaces()}</style>
      <Title />
      <Banners editor={editor} />
      <div className="dr-stu__bar">
        <div
          className="dr-seg dr-seg--ground"
          role="group"
          aria-label="Part of the design"
        >
          {PARTS.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              aria-pressed={part === key}
              onClick={() => show(key)}
            >
              {label}
              {key === 'check' && count > 0 && (
                <>
                  {' '}
                  <b className="dr-stu__count">
                    {count}
                    <span className="sr-only"> to fix</span>
                  </b>
                </>
              )}
            </button>
          ))}
        </div>
        <div className="dr-stu__acts">
          {/* aria-disabled, never disabled: focus stays on it after the last step back. */}
          <button
            type="button"
            className="dps-icon"
            aria-label={canUndo ? undoButtonName(studio.undoLabel) : 'Undo'}
            aria-disabled={!canUndo || undefined}
            onClick={() => {
              if (!canUndo) return;
              studio.undo();
              say('Undone');
            }}
          >
            <NavIcon name="undo" />
          </button>
          <button
            type="button"
            className="dr-btn dr-btn--small dr-stu__discard"
            aria-haspopup="dialog"
            aria-disabled={discardOff || undefined}
            onClick={() => {
              if (!discardOff)
                editor.setDiscardAsk({ busy: false, failed: false });
            }}
          >
            Discard
          </button>
          <button
            ref={publishRef}
            type="button"
            className="dr-btn dr-btn--small dr-stu__publish"
            aria-haspopup="dialog"
            aria-disabled={publishOff || undefined}
            onClick={() => {
              // Read-only: the notice above says why.
              if (readOnly) bannerRef.current?.focus();
              else if (!publishOff)
                editor.setGate({ busy: false, failure: null });
            }}
          >
            Publish
          </button>
        </div>
      </div>
      <div className="dr-stu">
        <div>
          <div className="dr-panel dr-stu__panel" inert={readOnly}>
            {part === 'look' ? (
              <StudioLook editor={editor} say={say} />
            ) : part === 'cover' ? (
              <StudioCover editor={editor} pick={pick} say={say} />
            ) : part === 'blocks' ? (
              <StudioBlocks editor={editor} say={say} />
            ) : (
              <StudioCheck editor={editor} onInput={input} />
            )}
          </div>
          <p className="dr-stu__only">
            Only the look lives here. Change your name, bio, links and amounts
            in{' '}
            <a className="dr-stu__in" href={MY_PAGE}>
              My page
            </a>
            .
          </p>
        </div>
        <div className="dr-stu__see">
          {wide && (
            <div
              className="dr-seg dr-seg--ground"
              role="group"
              aria-label="Preview size"
            >
              {(['phone', 'desktop'] as const).map((size) => (
                <button
                  key={size}
                  type="button"
                  aria-pressed={device === size}
                  onClick={() => editor.setDevice(size)}
                >
                  {size === 'phone' ? 'Phone' : 'Desktop'}
                </button>
              ))}
            </div>
          )}
          <Seen editor={editor} wide={wide} />
          <p className="dr-stu__said" role="status">
            {statusWords({
              save: studio.save,
              changed: published === 'same' ? false : canDiscard,
              previewing: studio.previewing,
              live: profile.pageState === 'live',
              lapsed: lapse !== null,
            })}
          </p>
          {studio.save === 'failed' && !readOnly && !studio.previewing && (
            <button
              type="button"
              className="dr-btn dr-btn--small dr-stu__again"
              onClick={studio.retry}
            >
              Try saving again
            </button>
          )}
        </div>
      </div>
      <StudioSheets
        editor={editor}
        onInput={input}
        chosen={pick.chosen}
        say={say}
        done={done}
        onDone={setDone}
      />
      <Toast text={text} />
    </>
  );
}

/** The page as the draft draws it: a picture only, never typed on (owner, 24 Dec 2026). */
function Seen({ editor, wide }: { editor: StudioEditorModel; wide: boolean }) {
  const room = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(360);
  useEffect(() => {
    const el = room.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const desktop = wide && editor.device === 'desktop';
  const { studio } = editor;
  return (
    <div ref={room} className="dr-stu__room">
      <div
        className="dr-stu__shell"
        data-device={desktop ? 'desktop' : 'phone'}
        data-testid="studio-preview"
      >
        <StudioPreview
          draft={editor.draft}
          images={studio.images}
          profile={editor.profile}
          draftCover={studio.draftCover}
          photoAccent={editor.photoAccent}
          frame={desktop ? 'desktop' : 'poster'}
          screen={studioScreen(width, wide)}
          spots={editor.spots}
          go={editor.go}
          onShown={editor.onShown}
          preload={editor.preload}
        />
      </div>
    </div>
  );
}

function Banner({
  title,
  children,
  action,
  focusRef,
}: {
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  focusRef?: RefObject<HTMLDivElement | null>;
}) {
  return (
    <div
      className="dr-notice"
      {...(focusRef ? { ref: focusRef, tabIndex: -1 } : {})}
    >
      <span>
        {title && <b>{title}</b>}
        {children}
      </span>
      {action}
    </div>
  );
}

const SeePro = () => (
  <Link className="dr-btn dr-btn--black dr-btn--small" href={PRO}>
    See Pro
  </Link>
);

/** What stands in the way, above everything: only one of each, the most serious first. */
function Banners({ editor }: { editor: StudioEditorModel }) {
  const {
    studio,
    readOnly,
    lapse,
    proStyle,
    style,
    reloadFailed,
    bannerRef,
    showLatestRef,
  } = editor;
  const latest = (
    <button
      ref={showLatestRef}
      type="button"
      className="dr-btn dr-btn--black dr-btn--small"
      onClick={() => void editor.showLatest(false)}
    >
      Show the latest
    </button>
  );
  return (
    <>
      {readOnly ? (
        <Banner
          title={
            studio.stale
              ? 'This design changed in another tab'
              : 'That change needs Pro'
          }
          action={latest}
          focusRef={bannerRef}
        >
          {studio.stale
            ? staleBannerWords(studio.unsaved)
            : 'Your design is kept as it was last saved.'}
          {reloadFailed && <em role="alert"> {RELOAD_FAILED}</em>}
        </Banner>
      ) : lapse ? (
        <Banner title="Your Pro has ended" action={<SeePro />}>
          {lapse.replace('Your Pro has ended. ', '')}
        </Banner>
      ) : (
        proStyle && (
          <Banner title={`${style.name} comes with Pro`} action={<SeePro />}>
            You can look, but it won’t be saved.
          </Banner>
        )
      )}
      {/* Always in the page, so the sentence is heard when it comes. */}
      <div role="status">
        {studio.notice && <Banner>{studio.notice}</Banner>}
      </div>
    </>
  );
}
