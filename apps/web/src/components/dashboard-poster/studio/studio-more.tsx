'use client';
import Link from 'next/link';
import type { StudioMode } from '@tipme/contracts';
import { BlocksTab } from '@/app/dashboard/studio/blocks-tab';
import { CheckPanel } from '@/app/dashboard/studio/check-panel';
import {
  ICONS,
  ProPill,
  RadioGroup,
  Segmented,
} from '@/app/dashboard/studio/segmented';
import { checkBadge } from '@/app/dashboard/studio/studio-editor-model';
import { StudioPreview } from '@/app/dashboard/studio/studio-preview';
import { StyleCards } from '@/app/dashboard/studio/style-cards';
import {
  StarterCard,
  useDoublePressGuard,
} from '@/app/dashboard/studio/starter-card';
import {
  MODE_LABEL,
  proBanner,
  styleHeading,
  withMode,
  withStyle,
} from '@/app/dashboard/studio/style-tab-model';
import { TemplateSection } from '@/app/dashboard/studio/template-section';
import {
  TABS,
  type StudioEditorModel,
} from '@/app/dashboard/studio/use-studio-editor';

const MODES: readonly StudioMode[] = ['light', 'dark', 'auto'];

/**
 * What today's Page Studio has beyond the reference, kept and set in the poster's cards (the
 * owner's rule: keep what the product has): the live preview (the real renderer, in its frame,
 * with the design check's spots), and the Style, Blocks and Check tabs. Style holds the templates,
 * the style cards and the appearance; Cover and Page colour are the cards above.
 */
export function StudioMore({ editor }: { editor: StudioEditorModel }) {
  const {
    id,
    studio,
    wide,
    tab,
    setTab,
    device,
    setDevice,
    refs,
    move,
    open,
    draft,
    plan,
    readOnly,
    count,
    profile,
    photoAccent,
    cardsId,
    coverChoice,
    starter,
    shownLinks,
    preloadTemplateSheets,
    target,
    input,
    showSpot,
    shown,
    openCoverPicker,
    proStyle,
    style,
    coverFromPreview,
    onCoverFile,
    spots,
    go,
    onShown,
    preload,
    canUndo,
  } = editor;
  const guard = useDoublePressGuard();
  const backToCards = () =>
    document
      .querySelector<HTMLElement>(
        `[aria-labelledby="${cardsId}"] [role="radio"][tabindex="0"]`,
      )
      ?.focus();

  return (
    <section className="dpst-more" aria-labelledby={`${id}-preview`}>
      <div className="dpst-live">
        <div className="dpst-live-head">
          <p id={`${id}-preview`} className="dpst-kicker">
            Live preview
          </p>
          {wide && (
            <RadioGroup
              label="Preview size"
              items={(['phone', 'desktop'] as const).map((d) => ({
                value: d,
                key: d,
              }))}
              value={device}
              onChange={setDevice}
              className="dpst-seg"
              itemClassName="dpst-segb"
              render={(item) => (item.value === 'phone' ? 'Phone' : 'Desktop')}
            />
          )}
        </div>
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
        <div className="pst-preview">
          <StudioPreview
            draft={draft}
            images={studio.images}
            profile={profile}
            draftCover={studio.draftCover}
            photoAccent={photoAccent}
            frame={wide ? device : 'small'}
            {...(coverFromPreview ? { onCoverFile } : {})}
            spots={spots}
            go={go}
            onShown={onShown}
            preload={preload}
          />
        </div>
      </div>
      <div className="dpst-card dpst-tabcard">
        <div role="tablist" aria-label="Page Studio" className="dpst-tabs">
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
              onClick={() => setTab(t.key)}
              onKeyDown={(event) => move(event, index)}
            >
              {t.label}
              {t.key === 'check' && (
                <span
                  className="dpst-badge"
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
            className="dpst-panel"
          >
            {tab === t.key &&
              (t.key === 'style' ? (
                <div
                  className="pst-style"
                  onClickCapture={guard.onClickCapture}
                >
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
                  <section className="pst-section" aria-labelledby={cardsId}>
                    <div className="pst-section__head">
                      <h2 id={cardsId}>Style</h2>
                      <span>{styleHeading(plan)}</span>
                    </div>
                    <StyleCards
                      doc={draft}
                      plan={plan}
                      name={profile.displayName}
                      photoAccent={photoAccent}
                      labelledBy={cardsId}
                      readOnly={readOnly}
                      onChange={(next) =>
                        studio.change(withStyle(draft, next, coverChoice))
                      }
                    />
                    {starter && (
                      <StarterCard
                        title={starter.title}
                        count={starter.count}
                        onStart={() => {
                          guard.arm();
                          backToCards();
                          starter.onStart();
                        }}
                        onDismiss={() => {
                          guard.arm();
                          backToCards();
                          starter.onDismiss();
                        }}
                      />
                    )}
                    {plan !== 'pro' && (
                      <Link className="pst-banner" href="/pro">
                        <ProPill large />
                        <span className="sr-only"> · </span>
                        <span className="pst-banner__words">{proBanner()}</span>
                        {ICONS.chevron}
                      </Link>
                    )}
                  </section>
                  <section
                    className="pst-section"
                    aria-labelledby={`${id}-mode`}
                  >
                    <div className="pst-section__head">
                      <h2 id={`${id}-mode`}>Appearance</h2>
                    </div>
                    <Segmented
                      labelledBy={`${id}-mode`}
                      options={MODES.map((m) => ({
                        value: m,
                        label: MODE_LABEL[m],
                        icon: ICONS[m],
                      }))}
                      value={draft.mode}
                      readOnly={readOnly}
                      onChange={(mode) => studio.change(withMode(draft, mode))}
                    />
                    <p className="pst-note">
                      Auto follows each visitor’s phone setting.
                    </p>
                  </section>
                  <button
                    type="button"
                    className="pst-order"
                    onClick={() => open('blocks')}
                  >
                    {ICONS.grip}
                    <span className="pst-order__words">
                      <b>Block order</b>
                      <span>Drag blocks in the Blocks tab</span>
                    </span>
                    {ICONS.chevron}
                  </button>
                </div>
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
                />
              ))}
          </div>
        ))}
      </div>
    </section>
  );
}
