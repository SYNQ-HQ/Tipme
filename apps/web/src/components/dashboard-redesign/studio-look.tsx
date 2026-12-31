'use client';
import { useEffect, useId, useState, type MouseEvent } from 'react';
import {
  CLASSIC_PURPLE,
  STUDIO_FREE_STYLES,
  STUDIO_STYLES,
  STUDIO_STYLE_IDS,
  TEMPLATE_COPY,
  fixedAccent,
  type LinkLabelId,
  type StudioMode,
  type StudioTemplateId,
  type TipLabelId,
} from '@tipme/contracts';
import { RadioGroup } from '@/app/dashboard/studio/segmented';
import { useDoublePressGuard } from '@/app/dashboard/studio/starter-card';
import {
  STARTER_DISMISS,
  starterLine,
} from '@/app/dashboard/studio/starter-layout';
import type { Starter } from '@/app/dashboard/studio/style-tab';
import {
  MODE_LABEL,
  accentNote,
  selectedAccent,
  styleCardLabel,
  withAccent,
  withMode,
  withStyle,
} from '@/app/dashboard/studio/style-tab-model';
import {
  TEMPLATE_UI,
  hiddenTemplateLine,
  linkRowChoices,
  shownTemplate,
  suggestedEmptyRows,
  templateCards,
  tipChoices,
  withLinkLabel,
  withTipLabel,
} from '@/app/dashboard/studio/template-model';
import { ADD_LINK } from '@/app/dashboard/studio/template-section';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { NavIcon } from '@/components/dashboard-poster/nav-icons';
import { pageColourChoices } from '@/lib/poster-studio';
import { styleLine } from '@/lib/redesign-studio';
import { apiFetch } from '@/lib/session-client';
import { Main, Quiet, SetSheet } from './settings-parts';

type Say = (words: string) => void;
const MODES: readonly StudioMode[] = ['light', 'dark', 'auto'];
/** The free styles first, then the rest in their own order. */
const STYLES = [
  ...STUDIO_FREE_STYLES,
  ...STUDIO_STYLE_IDS.filter((id) => !STUDIO_FREE_STYLES.includes(id)),
];

export const ProTag = () => (
  <span className="dr-tag dr-tag--pro dr-stu__pro">Pro</span>
);

/** Look: the style, the page's colour, light or dark, the words on it, and templates. */
export function StudioLook({
  editor,
  say,
}: {
  editor: StudioEditorModel;
  say: Say;
}) {
  const id = useId();
  const { draft, plan, readOnly, studio, cardsId, starter } = editor;
  const free = plan !== 'pro';
  const guard = useDoublePressGuard();
  const toCards = () =>
    document
      .querySelector<HTMLElement>(
        `[aria-labelledby="${cardsId}"] [role="radio"][tabindex="0"]`,
      )
      ?.focus();
  return (
    <div onClickCapture={guard.onClickCapture}>
      <Applied editor={editor} say={say} />
      <h2 id={cardsId}>Style</h2>
      <p className="dr-hint">{styleLine(plan, draft.style)}</p>
      <RadioGroup
        labelledBy={cardsId}
        items={STYLES.map((style) => ({
          value: style,
          key: style,
          label: styleCardLabel(style),
        }))}
        value={draft.style}
        readOnly={readOnly}
        onChange={(style) => {
          studio.change(withStyle(draft, style, editor.coverChoice));
          // Remembered for Home's suggestion (pro_suggestions), at most once a day. Lost, it is only
          // one try fewer.
          if (free && STUDIO_STYLES[style].plan === 'pro')
            void apiFetch('/v1/me/suggestions/style-tries', {
              method: 'POST',
              body: { style },
            });
        }}
        className="dr-stu__tiles"
        itemClassName="dr-stu__tile"
        render={(item) => (
          <>
            <i
              className="dr-stu__mini"
              data-style={item.value}
              style={{ ['--c' as string]: editor.accentHex }}
            >
              <u />
              <s />
              <b />
            </i>
            {STUDIO_STYLES[item.value].name}
            {free && STUDIO_STYLES[item.value].plan === 'pro' && <ProTag />}
          </>
        )}
      />
      {starter && (
        <StarterOffer
          starter={starter}
          before={() => {
            guard.arm();
            toCards();
          }}
        />
      )}
      <Colour editor={editor} say={say} />
      <h3 id={`${id}-mode`} className="dr-seth">
        Light or dark
      </h3>
      <div className="dr-seg" role="group" aria-labelledby={`${id}-mode`}>
        {MODES.map((mode) => (
          <button
            key={mode}
            type="button"
            aria-pressed={draft.mode === mode}
            onClick={() => {
              if (draft.mode !== mode) studio.change(withMode(draft, mode));
            }}
          >
            {MODE_LABEL[mode]}
          </button>
        ))}
      </div>
      <p className="dr-hint">Auto follows each visitor’s phone.</p>
      <PageWords editor={editor} />
      <Templates editor={editor} />
    </div>
  );
}

/** "Start with this layout": a few empty blocks to fill in, offered on a page with none. */
export function StarterOffer({
  starter,
  before,
}: {
  starter: Starter;
  before: () => void;
}) {
  const id = useId();
  return (
    <div className="dr-slip">
      <p id={id}>{starterLine(starter.count)}</p>
      <div className="dr-setacts">
        <button
          type="button"
          className="dr-btn dr-btn--black dr-btn--small"
          aria-describedby={id}
          onClick={() => {
            before();
            starter.onStart();
          }}
        >
          {starter.title}
        </button>
        <button
          type="button"
          className="dr-btn dr-btn--quiet dr-btn--small"
          onClick={() => {
            before();
            starter.onDismiss();
          }}
        >
          {STARTER_DISMISS}
        </button>
      </div>
    </div>
  );
}

function Colour({ editor, say }: { editor: StudioEditorModel; say: Say }) {
  const id = useId();
  const { draft, plan, readOnly, studio, photoAccent } = editor;
  const hasAvatar = studio.context.hasAvatar;
  const choices = pageColourChoices(draft.style, plan, hasAvatar);
  const note = accentNote(draft, { plan, hasAvatar, photoAccent });
  // The check's findings about the colour, beside the colour.
  const unreadable = studio.check.issues.filter(
    (i) => i.at.row === 'accent' && i.rule !== 'pro-only',
  );
  const locked = (event: MouseEvent<HTMLElement>) => {
    const pressed = (event.target as HTMLElement).closest(
      '[role="radio"][aria-disabled="true"]',
    );
    if (pressed && !readOnly && note) say(note);
  };
  return (
    <>
      <h3 id={`${id}-colour`} className="dr-seth">
        Page colour
      </h3>
      <div onClickCapture={locked}>
        <RadioGroup
          labelledBy={`${id}-colour`}
          items={choices.map((c) => ({
            value: c.value,
            key: c.value ?? 'tipme-purple',
            label: c.name,
            disabled: c.disabled,
            ...(c.value === 'photo' && note
              ? { describedBy: `${id}-note` }
              : {}),
          }))}
          value={selectedAccent(draft)}
          readOnly={readOnly}
          onChange={(accent) => studio.change(withAccent(draft, accent))}
          className="dr-stu__colours"
          itemClassName="dr-stu__colour"
          render={(item, checked) => {
            const c = choices.find((x) => x.value === item.value)!;
            if (c.fill === null || c.value === 'photo')
              return (
                <span className="dr-stu__photo">
                  <NavIcon name={c.disabled ? 'lock' : 'camera'} />
                  From your photo
                </span>
              );
            return (
              <span
                className="dr-stu__dot"
                style={{
                  background: c.fill,
                  // The tick in the colour's own label ink (Amber's is dark).
                  color:
                    c.value === null
                      ? CLASSIC_PURPLE.light.label
                      : fixedAccent(c.value).light.label,
                }}
              >
                {checked && <NavIcon name="check" />}
              </span>
            );
          }}
        />
      </div>
      {note && (
        <p id={`${id}-note`} className="dr-hint">
          {note}
        </p>
      )}
      <div role="status">
        {unreadable.map((issue) => (
          <p key={`${issue.rule}-${issue.message}`} className="dr-problem">
            {issue.message}
          </p>
        ))}
      </div>
    </>
  );
}

/** The words a template lets the page say: the Tip button, and each link. */
function PageWords({ editor }: { editor: StudioEditorModel }) {
  const id = useId();
  const { draft, plan, studio, shownLinks } = editor;
  if (plan !== 'pro' || !shownTemplate(draft)) return null;
  const tips = tipChoices(draft);
  const rows = linkRowChoices(draft, shownLinks);
  const missing = suggestedEmptyRows(draft, shownLinks);
  return (
    <>
      <h3 className="dr-seth">Words on your page</h3>
      <label className="dr-field" htmlFor={`${id}-tip`}>
        Tip button
      </label>
      <select
        id={`${id}-tip`}
        className="dr-input"
        value={tips.find((t) => t.chosen)?.value}
        onChange={(event) => {
          const label = event.target.value as TipLabelId;
          studio.update((doc) => withTipLabel(doc, label));
        }}
      >
        {tips.map((tip) => (
          <option key={tip.value} value={tip.value}>
            {tip.text}
          </option>
        ))}
      </select>
      {rows.map((row, i) => (
        <div key={row.url}>
          <label className="dr-field" htmlFor={`${id}-${i}`}>
            {row.selectName}
          </label>
          <select
            id={`${id}-${i}`}
            className="dr-input"
            value={row.chosen ?? ''}
            onChange={(event) => {
              const label = (event.target.value || null) as LinkLabelId | null;
              studio.update((doc) => withLinkLabel(doc, row.url, label));
            }}
          >
            {row.options.map((option) => (
              <option key={option.value ?? ''} value={option.value ?? ''}>
                {option.text}
              </option>
            ))}
          </select>
        </div>
      ))}
      {missing.map((label) => (
        <a key={label} className="dr-panel__link" href={ADD_LINK}>
          {TEMPLATE_UI.addYourLink(TEMPLATE_COPY.link[label])}
        </a>
      ))}
    </>
  );
}

/** "Musician applied. Undo", and what a template change left out. */
function Applied({ editor, say }: { editor: StudioEditorModel; say: Say }) {
  const { studio, draft, canUndo } = editor;
  const applied = studio.templateApplied;
  const hidden = hiddenTemplateLine(draft);
  return (
    <>
      <div role="status">
        {applied && (
          <div className="dr-slip">
            <b>{TEMPLATE_UI.appliedSaid(TEMPLATE_COPY.name[applied])}</b>
            <button
              type="button"
              className="dr-panel__link"
              onClick={() => {
                if (!canUndo) return;
                studio.undo();
                say('Undone');
              }}
            >
              {TEMPLATE_UI.undo}
            </button>
          </div>
        )}
        {studio.templateNotice && (
          <p className="dr-slip">{studio.templateNotice}</p>
        )}
      </div>
      {hidden && <p className="dr-slip">{hidden}</p>}
    </>
  );
}

function Templates({ editor }: { editor: StudioEditorModel }) {
  const { draft, plan, studio, readOnly, preloadTemplateSheets } = editor;
  const [asked, setAsked] = useState<StudioTemplateId | null>(null);
  if (readOnly && asked) setAsked(null);
  const free = plan !== 'pro';
  const shown = shownTemplate(draft);
  useEffect(() => {
    preloadTemplateSheets();
  }, [preloadTemplateSheets]);
  return (
    <>
      <h3 className="dr-seth">{TEMPLATE_UI.heading}</h3>
      <p className="dr-hint">
        {free && 'Templates come with Pro. '}
        {TEMPLATE_UI.keeps}
      </p>
      <div className="dr-setlist dr-stu__rows">
        {templateCards().map((card) => (
          <button
            key={card.id}
            type="button"
            className="dr-row dr-row--go"
            onClick={() => setAsked(card.id)}
          >
            <span className="dr-row__words">
              <b>{card.name}</b>
              <small>{card.description}</small>
            </span>
            {shown?.id === card.id ? (
              <span className="dr-tag dr-tag--pro">In use</span>
            ) : (
              free && <ProTag />
            )}
            <NavIcon name="chev" />
          </button>
        ))}
      </div>
      {draft.template && (
        <button
          type="button"
          className="dr-panel__link"
          onClick={() => studio.applyTemplate(null)}
        >
          Stop using the {TEMPLATE_COPY.name[draft.template]} template
        </button>
      )}
      {asked && (
        <SetSheet
          title={TEMPLATE_UI.confirmTitle(TEMPLATE_COPY.name[asked])}
          onClose={() => setAsked(null)}
        >
          <TemplateAsk free={free} />
          <Main
            type="button"
            onClick={() => {
              setAsked(null);
              studio.applyTemplate(asked);
              window.scrollTo(0, 0);
            }}
          >
            {free ? 'Try it' : TEMPLATE_UI.confirmYes}
          </Main>
          <Quiet onClick={() => setAsked(null)}>{TEMPLATE_UI.confirmNo}</Quiet>
        </SetSheet>
      )}
    </>
  );
}

export const TemplateAsk = ({ free }: { free: boolean }) => (
  <p className="dr-hint">
    It changes your style, colour, cover and button words. {TEMPLATE_UI.keeps}
    {free && ' Templates come with Pro: you can look, but it won’t be saved.'}
  </p>
);
