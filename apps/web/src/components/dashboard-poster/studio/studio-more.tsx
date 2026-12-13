'use client';
import Link from 'next/link';
import type { StudioMode } from '@tipme/contracts';
import { BlocksTab } from '@/app/dashboard/studio/blocks-tab';
import { CheckPanel } from '@/app/dashboard/studio/check-panel';
import { ICONS, ProPill, Segmented } from '@/app/dashboard/studio/segmented';
import { checkBadge } from '@/app/dashboard/studio/studio-editor-model';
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
 * What today's Page Studio has beyond the reference, kept in the right-hand column under the
 * reference's cards (the owner's rule: keep what the product has): the Style, Blocks and Check
 * tabs. Style holds the templates, the style cards, the appearance and the way to block order;
 * Cover and Page colour are the cards above, and the phone is the live preview.
 */
export function StudioMore({ editor }: { editor: StudioEditorModel }) {
  const {
    id,
    studio,
    tab,
    setTab,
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
    <section className="dpst-more" aria-label="Style, blocks and check">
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
