'use client';
import Link from 'next/link';
import { TEMPLATE_COPY, type MyStudio } from '@tipme/contracts';
import { Button, EmptySlip, Skeleton, Slip } from '@tipme/ui';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { LoadFailed } from '@/components/dashboard/load-failed';
import { BlocksTab } from './blocks-tab';
import { CheckPanel } from './check-panel';
import { ProPill, RadioGroup } from './segmented';
import { PublishDialog } from './publish-dialog';
import {
  RELOAD_FAILED,
  checkBadge,
  publishLabel,
  SAVE_WORDS,
  saveWords,
  staleBannerWords,
} from './studio-editor-model';
import { StudioPreview } from './studio-preview';
import { StyleTab } from './style-tab';
import { TemplateSection } from './template-section';
import { TEMPLATE_UI } from './template-model';
import { styleSummary } from './style-tab-model';
import { TABS, useStudioEditor, useStudioRead } from './use-studio-editor';
import { undoButtonName } from './undo-stack';
import { editorFontFaces } from './editor-fonts';
import './studio-editor.css';

const MY_PAGE = '/dashboard/settings#page';

/**
 * Page Studio (styles spec §10; plan Task 12, PR 4a): the editor on v2, for every page (Free saves
 * and publishes the free styles, §11). Reached from My page while the `page_studio` switch is on;
 * the API answers 404 while it is off, and so does this page.
 */
export function StudioEditorRoute() {
  const { answer, read } = useStudioRead();
  if (answer.state === 'loading')
    return (
      <div className="dashboard-loading">
        <Skeleton label="Loading Page Studio" />
      </div>
    );
  if (answer.state === 'failed')
    return (
      <div className="pst-gate">
        <h1 className="pst-gate__title">Page Studio</h1>
        <LoadFailed title="Page Studio didn’t load" onRetry={read} />
      </div>
    );
  if (answer.state === 'off')
    return (
      <div className="pst-gate">
        <h1 className="pst-gate__title">Page Studio</h1>
        <EmptySlip
          title="Page Studio isn’t open yet"
          action={
            <Link className="tm-button tm-button--secondary" href={MY_PAGE}>
              Back to My page
            </Link>
          }
        >
          Your page stays as it is for now.
        </EmptySlip>
      </div>
    );
  return <StudioEditor initial={answer.studio} />;
}

function StudioEditor({ initial }: { initial: MyStudio }) {
  const {
    id,
    studio,
    wide,
    tab,
    setTab,
    device,
    setDevice,
    target,
    coverChoice,
    setCoverChoice,
    coverPickerRef,
    setCoverPickerBusy,
    refs,
    publishRef,
    gate,
    setGate,
    bannerRef,
    showLatestRef,
    reloadFailed,
    discardAsk,
    setDiscardAsk,
    setupAsk,
    closeSetup,
    acceptSetup,
    cardsId,
    readOnly,
    count,
    draft,
    plan,
    photoAccent,
    published,
    canUndo,
    shownLinks,
    preload,
    preloadTemplateSheets,
    spots,
    go,
    showSpot,
    shown,
    onShown,
    bar,
    showLatest,
    discard,
    closeGate,
    publish,
    open,
    openCoverPicker,
    onCoverFile,
    input,
    move,
    starter,
    style,
    proStyle,
    lapse,
    coverFromPreview,
    accentName,
    accentHex,
    profile,
  } = useStudioEditor(initial);
  const preview = (frame: 'small' | 'phone' | 'desktop') => (
    <div className="pst-preview">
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
      <StudioPreview
        draft={draft}
        images={studio.images}
        profile={profile}
        draftCover={studio.draftCover}
        photoAccent={photoAccent}
        frame={frame}
        {...(coverFromPreview ? { onCoverFile } : {})}
        spots={spots}
        go={go}
        onShown={onShown}
        preload={preload}
      />
    </div>
  );

  return (
    <div className="pst">
      <style>{editorFontFaces()}</style>
      <header className="pst-bar">
        <div className="pst-bar__name">
          <h1 className="pst-bar__title">Page Studio</h1>
          <p className="pst-bar__status" role="status">
            {saveWords(studio.save, published, studio.previewing)}
          </p>
          {/* As wide as the longest status line, so the bar's rows never change with it. */}
          <span className="pst-bar__sizer" aria-hidden="true">
            {SAVE_WORDS.map((words) => (
              <span key={words}>{words}</span>
            ))}
          </span>
        </div>
        <div className="pst-bar__actions">
          {studio.save === 'failed' && !readOnly && (
            <Button variant="secondary" onClick={studio.retry}>
              Try saving again
            </Button>
          )}
          {wide && (
            <RadioGroup
              label="Preview size"
              items={(['phone', 'desktop'] as const).map((d) => ({
                value: d,
                key: d,
              }))}
              value={device}
              onChange={setDevice}
              className="pst-device"
              itemClassName="pst-device__choice"
              render={(item) => (item.value === 'phone' ? 'Phone' : 'Desktop')}
            />
          )}
          <Link className="tm-button tm-button--quiet" href={MY_PAGE}>
            Back to My page
          </Link>
          {/* aria-disabled, never disabled: focus stays on it after the last undo. */}
          <Button
            variant="quiet"
            className="pst-bar__undo"
            aria-label={canUndo ? undoButtonName(studio.undoLabel) : undefined}
            aria-disabled={!canUndo || undefined}
            onClick={() => {
              if (canUndo) studio.undo();
            }}
          >
            Undo
          </Button>
          <Button
            variant="quiet"
            className="pst-bar__discard"
            aria-haspopup="dialog"
            aria-disabled={bar.discardOff || undefined}
            onClick={() => {
              if (!bar.discardOff)
                setDiscardAsk({ busy: false, failed: false });
            }}
          >
            Discard changes
          </Button>
          {/* aria-disabled, never disabled: while issues remain it stays focusable and opens the list. */}
          <button
            ref={publishRef}
            type="button"
            className="pst-publish-button"
            aria-disabled={bar.publishOff || undefined}
            aria-haspopup="dialog"
            onClick={() => {
              // Read-only (another tab saved, or a save needed Pro): the banner says why. A cover
              // write on its way: nothing until it settles.
              if (readOnly) bannerRef.current?.focus();
              else if (bar.publishOpens)
                setGate({ busy: false, failure: null });
            }}
          >
            {publishLabel(count)}
          </button>
        </div>
      </header>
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
        className="pst-notice"
        role="status"
        data-shown={studio.notice ? true : undefined}
      >
        {studio.notice}
      </p>
      {/* §12.5: Pro has ended and the published page uses Pro. The draft stays editable on Free. */}
      {lapse && (
        <p className="pst-lapse">
          {lapse} <Link href="/pro">See Pro</Link>
        </p>
      )}
      {readOnly && (
        <div ref={bannerRef} tabIndex={-1} className="pst-banner">
          {studio.stale ? (
            <Slip tone="neutral" title="This draft changed in another tab">
              {staleBannerWords(studio.unsaved)}{' '}
              <Button
                ref={showLatestRef}
                variant="secondary"
                onClick={() => void showLatest(false)}
              >
                Show the latest
              </Button>
            </Slip>
          ) : (
            <Slip tone="neutral" title="That change needs Pro">
              Your draft is kept as it was last saved.{' '}
              <Link href="/pro">See Pro</Link>{' '}
              <Button
                ref={showLatestRef}
                variant="secondary"
                onClick={() => void showLatest(false)}
              >
                Show the latest
              </Button>
            </Slip>
          )}
          {reloadFailed && (
            <p className="pst-banner__failed" role="alert">
              {RELOAD_FAILED}
            </p>
          )}
        </div>
      )}
      <div className="pst-body">
        {wide && (
          <section className="pst-stage" aria-labelledby={`${id}-preview`}>
            {device === 'desktop' ? preview('desktop') : preview('phone')}
            <div className="pst-stage__words">
              <p id={`${id}-preview`} className="pst-stage__kicker">
                Live preview
              </p>
              <p className="pst-stage__name">{style.name}</p>
              <p className="pst-stage__mood">
                {style.mood}.{' '}
                {draft.accent === 'photo'
                  ? 'Your accent comes from your photo, checked for contrast.'
                  : draft.accent === null
                    ? `Its own accent is ${accentName}.`
                    : `Your accent is ${accentName}.`}
              </p>
              <p className="pst-stage__chip">
                <span style={{ background: accentHex }} aria-hidden="true" />
                {accentName} · {accentHex}
              </p>
            </div>
          </section>
        )}
        <div className="pst-side">
          <div role="tablist" aria-label="Page Studio" className="pst-tabs">
            {TABS.map((t, index) => (
              <button
                key={t.key}
                ref={(node) => {
                  refs.current[t.key] = node;
                }}
                type="button"
                role="tab"
                id={`${id}-${t.key}-tab`}
                aria-controls={`${id}-${t.key}-panel`}
                aria-selected={tab === t.key}
                tabIndex={tab === t.key ? 0 : -1}
                className="pst-tabs__tab"
                onClick={() => setTab(t.key)}
                onKeyDown={(event) => move(event, index)}
              >
                {t.label}
                {t.key === 'check' && (
                  <span
                    className="pst-tabs__badge"
                    data-pass={count === 0 || undefined}
                  >
                    {checkBadge(count)}
                  </span>
                )}
              </button>
            ))}
          </div>
          {TABS.map((t) => (
            <div
              key={t.key}
              role="tabpanel"
              id={`${id}-${t.key}-panel`}
              aria-labelledby={`${id}-${t.key}-tab`}
              hidden={tab !== t.key}
              className="pst-panel"
            >
              {tab === t.key &&
                (t.key === 'style' ? (
                  <StyleTab
                    draft={draft}
                    plan={plan}
                    name={profile.displayName}
                    hasAvatar={studio.context.hasAvatar}
                    photoAccent={photoAccent}
                    check={studio.check}
                    cardsId={cardsId}
                    coverChoice={coverChoice}
                    onCoverChoice={setCoverChoice}
                    coverFraming={studio.coverFraming}
                    cover={{
                      draftCover: studio.draftCover,
                      liveHasPhoto: Boolean(profile.coverChoice?.hasPhoto),
                      liveKey:
                        profile.cover?.kind === 'photo'
                          ? profile.cover.path
                          : null,
                      liveCoverChangedAt: studio.liveCoverChangedAt,
                      upload: studio.cover.upload,
                      remove: studio.cover.remove,
                      keepLive: studio.cover.keepLive,
                      busy: studio.coverBusy,
                      handleRef: coverPickerRef,
                      onBusy: setCoverPickerBusy,
                    }}
                    onCoverPhoto={() => openCoverPicker()}
                    {...(wide
                      ? {}
                      : {
                          preview: (
                            <div className="pst-phone-preview">
                              {preview('small')}
                            </div>
                          ),
                        })}
                    onChange={studio.change}
                    onBlocks={() => open('blocks')}
                    readOnly={readOnly}
                    starter={starter}
                    templates={
                      <TemplateSection
                        draft={draft}
                        plan={plan}
                        previewing={studio.previewing}
                        name={profile.displayName}
                        photoAccent={photoAccent}
                        links={shownLinks}
                        readOnly={readOnly}
                        applied={studio.templateApplied}
                        notice={studio.templateNotice}
                        onApply={studio.applyTemplate}
                        onUpdate={studio.update}
                        onUndo={() => {
                          if (canUndo) studio.undo();
                        }}
                        onMount={preloadTemplateSheets}
                      />
                    }
                  />
                ) : t.key === 'blocks' ? (
                  <BlocksTab
                    draft={draft}
                    plan={plan}
                    update={studio.update}
                    readOnly={readOnly}
                    images={studio.images}
                    upload={studio.upload}
                    links={studio.context.profile.links}
                    target={target}
                    starter={starter}
                    hints={studio.starterHints}
                  />
                ) : (
                  <CheckPanel
                    id={`${id}-tab-check`}
                    check={studio.check}
                    draft={draft}
                    images={studio.images}
                    onFix={studio.fix}
                    onInput={input}
                    onShow={showSpot}
                    onCoverPicker={() => openCoverPicker()}
                    shown={shown}
                    readOnly={readOnly}
                    {...(wide
                      ? {}
                      : {
                          preview: (
                            <div className="pst-phone-preview">
                              {preview('small')}
                            </div>
                          ),
                        })}
                  />
                ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
