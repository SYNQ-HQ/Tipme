'use client';
import Link from 'next/link';
import { TEMPLATE_COPY } from '@tipme/contracts';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { PublishDialog } from '@/app/dashboard/studio/publish-dialog';
import {
  RELOAD_FAILED,
  publishLabel,
  saveWords,
  staleBannerWords,
} from '@/app/dashboard/studio/studio-editor-model';
import { styleSummary } from '@/app/dashboard/studio/style-tab-model';
import { TEMPLATE_UI } from '@/app/dashboard/studio/template-model';
import { undoButtonName } from '@/app/dashboard/studio/undo-stack';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { DISCARD_KEEPS, UNDO_COVERS } from '@/lib/poster-studio';

/**
 * Today's draft controls in the poster's pills (the reference has none: Page Studio keeps Draft and
 * Publish, undo and discard): where the draft is, Undo, Discard changes and Publish, then today's
 * dialogs and banners. Every rule is the shared editor's (useStudioEditor); this only draws.
 */
export function StudioBar({ editor }: { editor: StudioEditorModel }) {
  const {
    studio,
    published,
    readOnly,
    canUndo,
    bar,
    count,
    gate,
    setGate,
    publishRef,
    bannerRef,
    showLatestRef,
    reloadFailed,
    discardAsk,
    setDiscardAsk,
    setupAsk,
    acceptSetup,
    closeSetup,
    showLatest,
    publish,
    closeGate,
    discard,
    input,
    lapse,
    draft,
  } = editor;
  return (
    <>
      <div className="dpst-bar">
        <p className="dpst-status" role="status">
          {saveWords(studio.save, published, studio.previewing)}
        </p>
        <span id="dpst-undo-covers" className="sr-only">
          {UNDO_COVERS}
        </span>
        <div className="dpst-acts">
          {studio.save === 'failed' && !readOnly && (
            <button
              type="button"
              className="dpst-pill dpst-pill-ghost"
              onClick={studio.retry}
            >
              Try saving again
            </button>
          )}
          {/* aria-disabled, never disabled: focus stays on it after the last undo. */}
          <button
            type="button"
            className="dpst-pill dpst-pill-ghost"
            aria-label={canUndo ? undoButtonName(studio.undoLabel) : undefined}
            aria-describedby="dpst-undo-covers"
            aria-disabled={!canUndo || undefined}
            onClick={() => {
              if (canUndo) studio.undo();
            }}
          >
            Undo
          </button>
          <button
            type="button"
            className="dpst-pill dpst-pill-ghost"
            aria-haspopup="dialog"
            aria-disabled={bar.discardOff || undefined}
            onClick={() => {
              if (!bar.discardOff)
                setDiscardAsk({ busy: false, failed: false });
            }}
          >
            Discard changes
          </button>
          {/* aria-disabled, never disabled: while issues remain it stays focusable and opens the list. */}
          <button
            ref={publishRef}
            type="button"
            className="dpst-pill dpst-pill-k"
            aria-disabled={bar.publishOff || undefined}
            aria-haspopup="dialog"
            onClick={() => {
              if (readOnly) bannerRef.current?.focus();
              else if (bar.publishOpens)
                setGate({ busy: false, failure: null });
            }}
          >
            {publishLabel(count)}
          </button>
        </div>
      </div>
      {gate && (
        <PublishDialog
          check={studio.check}
          summary={styleSummary(draft, draft.blocks.length, studio.draftCover)}
          busy={gate.busy}
          failure={gate.failure}
          save={studio.save}
          unsaved={studio.unsaved}
          onShowLatest={() => void showLatest(true)}
          readOnly={readOnly}
          onPublish={() => void publish()}
          onFix={studio.fix}
          onInput={(issue, fixId) => {
            closeGate(false);
            input(issue, fixId);
          }}
          onClose={() => closeGate()}
        />
      )}
      {discardAsk && (
        <ConfirmDialog
          title="Discard your changes?"
          confirm="Discard changes"
          cancel="Keep editing"
          busy={discardAsk.busy}
          onConfirm={() => void discard()}
          onCancel={() => setDiscardAsk(null)}
        >
          <p>Your page stays as it is now.</p>
          <p>{DISCARD_KEEPS}</p>
          {discardAsk.failed && (
            <p className="pst-publish__failed" role="alert">
              Your changes weren’t discarded. Try again in a moment.
            </p>
          )}
        </ConfirmDialog>
      )}
      {setupAsk && (
        <ConfirmDialog
          title={TEMPLATE_UI.confirmTitle(TEMPLATE_COPY.name[setupAsk])}
          confirm={TEMPLATE_UI.confirmYes}
          cancel={TEMPLATE_UI.confirmNo}
          onConfirm={acceptSetup}
          onCancel={closeSetup}
        >
          <p>{TEMPLATE_UI.keeps}</p>
        </ConfirmDialog>
      )}
      {/* R4: an undo the server refused on Free. Always rendered, so the sentence is announced. */}
      <p
        className="dpst-notice"
        role="status"
        data-shown={studio.notice ? true : undefined}
      >
        {studio.notice}
      </p>
      {lapse && (
        <p className="dpst-banner">
          {lapse} <Link href="/pro">See Pro</Link>
        </p>
      )}
      {readOnly && (
        <div ref={bannerRef} tabIndex={-1} className="dpst-banner">
          <b>
            {studio.stale
              ? 'This draft changed in another tab'
              : 'That change needs Pro'}
          </b>{' '}
          {studio.stale ? (
            staleBannerWords(studio.unsaved)
          ) : (
            <>
              Your draft is kept as it was last saved.{' '}
              <Link href="/pro">See Pro</Link>
            </>
          )}{' '}
          <button
            ref={showLatestRef}
            type="button"
            className="dpst-pill dpst-pill-k"
            onClick={() => void showLatest(false)}
          >
            Show the latest
          </button>
          {reloadFailed && (
            <span className="dpst-hint" data-bad role="alert">
              {RELOAD_FAILED}
            </span>
          )}
        </div>
      )}
    </>
  );
}
