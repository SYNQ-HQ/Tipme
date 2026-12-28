import { useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import {
  CLASSIC_PURPLE,
  STUDIO_FREE_STYLES,
  STUDIO_STYLES,
  STUDIO_STYLE_IDS,
  TEMPLATE_COPY,
  fixedAccent,
  type LinkLabelId,
  type StudioMode,
  type StudioStyleId,
  type StudioTemplateId,
  type TipLabelId,
} from '@tipme/contracts';
import {
  STARTER_DISMISS,
  starterLine,
} from '@/app/dashboard/studio/starter-layout';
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
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { pageColourChoices } from '@/lib/poster-studio';
import { styleLine } from '@/lib/redesign-studio';
import { Acts } from '~/settings/parts';
import { Chips, Choices, Problem, Row, Slip } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import {
  Colours,
  Head,
  Hint,
  PillTag,
  ProTag,
  Sub,
  Swatch,
  Tile,
  Tiles,
} from './bits';

/** Where links are changed (template-section.tsx on the website). */
const LINKS = '/dashboard/settings#links';
/** The link keeps its own words. */
const NO_WORDS = 'own' as const;
const MODES: readonly StudioMode[] = ['light', 'dark', 'auto'];
/** The free styles first, then the rest in their own order. */
const STYLES = [
  ...STUDIO_FREE_STYLES,
  ...STUDIO_STYLE_IDS.filter((id) => !STUDIO_FREE_STYLES.includes(id)),
];

type Starter = NonNullable<StudioEditorModel['starter']>;
type Part = {
  editor: StudioEditorModel;
  /** Up to the preview, where a big change shows. */
  toTop: () => void;
};

/** Look: the style, the page's colour, light or dark, the words on it, and templates. */
export function Look({ editor, toTop }: Part) {
  const { draft, plan, studio, starter } = editor;
  const free = plan !== 'pro';
  return (
    <>
      <Applied editor={editor} />
      <Head>Style</Head>
      <Hint>{styleLine(plan, draft.style)}</Hint>
      <Tiles label="Style">
        {STYLES.map((style) => (
          <Tile
            key={style}
            name={STUDIO_STYLES[style].name}
            label={styleCardLabel(style)}
            on={draft.style === style}
            height={84}
            after={
              free && STUDIO_STYLES[style].plan === 'pro' ? <ProTag /> : null
            }
            onPress={() =>
              studio.change(withStyle(draft, style, editor.coverChoice))
            }
          >
            <Mini style={style} colour={editor.accentHex} />
          </Tile>
        ))}
      </Tiles>
      {starter && <StarterOffer starter={starter} />}
      <Colour editor={editor} />
      <Sub>Light or dark</Sub>
      <Chips
        label="Light or dark"
        on="sheet"
        fill
        value={draft.mode}
        options={MODES.map((mode) => ({ id: mode, label: MODE_LABEL[mode] }))}
        onChange={(mode) => {
          if (draft.mode !== mode) studio.change(withMode(draft, mode));
        }}
      />
      <Hint>Auto follows each visitor’s phone.</Hint>
      <PageWords editor={editor} />
      <Templates editor={editor} toTop={toTop} />
    </>
  );
}

/** "Start with this layout": a few empty blocks to fill in, offered on a page with none. */
export function StarterOffer({ starter }: { starter: Starter }) {
  return (
    <>
      <Slip>{starterLine(starter.count)}</Slip>
      <View style={styles.acts}>
        <Button
          label={starter.title}
          kind="black"
          small
          onPress={starter.onStart}
        />
        <Button
          label={STARTER_DISMISS}
          kind="quiet"
          small
          onPress={starter.onDismiss}
        />
      </View>
    </>
  );
}

function Colour({ editor }: { editor: StudioEditorModel }) {
  const { draft, plan, studio, photoAccent } = editor;
  const hasAvatar = studio.context.hasAvatar;
  const choices = pageColourChoices(draft.style, plan, hasAvatar);
  const note = accentNote(draft, { plan, hasAvatar, photoAccent });
  const chosen = selectedAccent(draft);
  // The check's findings about the colour, beside the colour.
  const unreadable = studio.check.issues.filter(
    (issue) => issue.at.row === 'accent' && issue.rule !== 'pro-only',
  );
  return (
    <>
      <Sub>Page colour</Sub>
      <Colours label="Page colour">
        {choices.map((c) => (
          <Swatch
            key={c.value ?? 'tipme-purple'}
            name={c.name}
            on={c.value === chosen}
            off={c.disabled}
            {...(c.fill === null || c.value === 'photo'
              ? {
                  words: 'From your photo',
                  icon: c.disabled ? 'lock' : 'camera',
                }
              : {
                  fill: c.fill,
                  // The tick in the colour's own label ink (Amber's is dark).
                  ink:
                    c.value === null
                      ? CLASSIC_PURPLE.light.label
                      : fixedAccent(c.value).light.label,
                })}
            onPress={() => {
              if (c.disabled) {
                if (note) say(note);
              } else if (c.value !== chosen)
                studio.change(withAccent(draft, c.value));
            }}
          />
        ))}
      </Colours>
      {note && <Hint>{note}</Hint>}
      {unreadable.map((issue) => (
        <Problem key={`${issue.rule}-${issue.message}`}>
          {issue.message}
        </Problem>
      ))}
    </>
  );
}

/** The words a template lets the page say: the Tip button, and each link. */
function PageWords({ editor }: { editor: StudioEditorModel }) {
  const { draft, plan, studio, shownLinks } = editor;
  if (plan !== 'pro' || !shownTemplate(draft)) return null;
  return (
    <>
      <Sub>Words on your page</Sub>
      <Select
        first
        label="Tip button"
        options={tipChoices(draft).map((one) => ({
          id: one.value,
          label: one.text,
          on: one.chosen,
        }))}
        onChange={(label: TipLabelId) =>
          studio.update((doc) => withTipLabel(doc, label))
        }
      />
      {linkRowChoices(draft, shownLinks).map((row) => (
        <Select
          key={row.url}
          label={row.selectName}
          options={row.options.map((one) => ({
            id: one.value ?? NO_WORDS,
            label: one.text,
            on: one.value === row.chosen,
          }))}
          onChange={(label: LinkLabelId | typeof NO_WORDS) =>
            studio.update((doc) =>
              withLinkLabel(doc, row.url, label === NO_WORDS ? null : label),
            )
          }
        />
      ))}
      {suggestedEmptyRows(draft, shownLinks).map((label) => (
        <SheetLink
          key={label}
          label={TEMPLATE_UI.addYourLink(TEMPLATE_COPY.link[label])}
          href={LINKS}
        />
      ))}
    </>
  );
}

/** One of a few words, chosen in a sheet of its own. */
function Select<T extends string>({
  label,
  options,
  onChange,
  first = false,
}: {
  label: string;
  options: readonly { id: T; label: string; on: boolean }[];
  onChange: (next: T) => void;
  first?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const now = options.find((one) => one.on);
  return (
    <>
      <Row
        on="sheet"
        first={first}
        title={label}
        small={now?.label}
        onPress={() => setOpen(true)}
      />
      <Sheet open={open} onClose={() => setOpen(false)} title={label}>
        <Choices
          label={label}
          options={options}
          value={now?.id ?? null}
          onChange={(next) => {
            if (next !== now?.id) onChange(next);
            setOpen(false);
          }}
        />
      </Sheet>
    </>
  );
}

export function SheetLink(to: {
  label: string;
  href?: string;
  onPress?: () => void;
}) {
  const t = useTheme();
  return <TextButton color={t.sheetLink} {...to} />;
}

/** "Musician applied. Undo", and what a template change left out. */
function Applied({ editor }: { editor: StudioEditorModel }) {
  const { studio, draft, canUndo } = editor;
  const applied = studio.templateApplied;
  const hidden = hiddenTemplateLine(draft);
  return (
    <>
      <View accessibilityLiveRegion="polite">
        {applied && (
          <>
            <Slip
              title={TEMPLATE_UI.appliedSaid(TEMPLATE_COPY.name[applied])}
            />
            <SheetLink
              label={TEMPLATE_UI.undo}
              onPress={() => {
                if (!canUndo) return;
                studio.undo();
                say('Undone');
              }}
            />
          </>
        )}
        {studio.templateNotice && <Slip>{studio.templateNotice}</Slip>}
      </View>
      {hidden && <Slip>{hidden}</Slip>}
    </>
  );
}

function Templates({ editor, toTop }: Part) {
  const { draft, plan, studio, readOnly, preloadTemplateSheets } = editor;
  const [asked, setAsked] = useState<StudioTemplateId | null>(null);
  // Its name stays on the sheet while it slides away.
  const [last, setLast] = useState<StudioTemplateId | null>(null);
  if (readOnly && asked) setAsked(null);
  const free = plan !== 'pro';
  const shown = shownTemplate(draft);
  useEffect(() => {
    preloadTemplateSheets();
  }, [preloadTemplateSheets]);
  return (
    <>
      <Sub>{TEMPLATE_UI.heading}</Sub>
      <Hint>
        {free && 'Templates come with Pro. '}
        {TEMPLATE_UI.keeps}
      </Hint>
      {templateCards().map((one, i) => (
        <Row
          key={one.id}
          on="sheet"
          first={i === 0}
          title={one.name}
          small={one.description}
          chev
          end={
            shown?.id === one.id ? (
              <PillTag>In use</PillTag>
            ) : free ? (
              <ProTag />
            ) : undefined
          }
          onPress={() => {
            setAsked(one.id);
            setLast(one.id);
          }}
        />
      ))}
      {draft.template && (
        <SheetLink
          label={`Stop using the ${TEMPLATE_COPY.name[draft.template]} template`}
          onPress={() => studio.applyTemplate(null)}
        />
      )}
      {last && (
        <Sheet
          open={asked !== null}
          title={TEMPLATE_UI.confirmTitle(TEMPLATE_COPY.name[last])}
          onClose={() => setAsked(null)}
        >
          <TemplateAsk free={free}>
            <Button
              full
              label={free ? 'Try it' : TEMPLATE_UI.confirmYes}
              onPress={() => {
                setAsked(null);
                studio.applyTemplate(last);
                toTop();
              }}
            />
            <Button
              full
              kind="quiet"
              label={TEMPLATE_UI.confirmNo}
              onPress={() => setAsked(null)}
            />
          </TemplateAsk>
        </Sheet>
      )}
    </>
  );
}

/** What a template changes, said before it does. */
export const TemplateAsk = ({
  free,
  children,
}: {
  free: boolean;
  children: ReactNode;
}) => (
  <>
    <Hint>
      It changes your style, colour, cover and button words. {TEMPLATE_UI.keeps}
      {free && ' Templates come with Pro: you can look, but it won’t be saved.'}
    </Hint>
    <Acts>{children}</Acts>
  </>
);

/** A style in four shapes: its ground, its cover, its name and its button (`null`: not drawn). */
const SHAPES: Record<
  StudioStyleId,
  {
    ground?: string;
    cover?: ViewStyle | null;
    name?: ViewStyle;
    button?: ViewStyle;
  }
> = {
  classic: {},
  clear: {
    cover: { height: 16, opacity: 0.35 },
    button: { borderRadius: 7 },
  },
  journal: {
    ground: '#f5f0e8',
    cover: { top: 9, right: '12%', left: '12%', height: 22 },
    button: { borderRadius: 9 },
  },
  linen: {
    ground: '#f5f0e8',
    cover: { opacity: 0.45 },
    name: { height: 4 },
    button: { borderRadius: 5 },
  },
  stage: {
    ground: '#0f0d13',
    name: { right: '22%', left: '22%', backgroundColor: '#ffffff' },
  },
  // Its ground is the page's own colour.
  signboard: {
    cover: null,
    name: { top: 20, right: '12%', height: 18, backgroundColor: '#ffffff' },
    button: { borderRadius: 11, backgroundColor: '#ffffff' },
  },
  sprint: {
    cover: { height: 22 },
    name: {
      top: 38,
      right: '12%',
      height: 14,
      transform: [{ skewX: '-14deg' }],
    },
    button: { borderRadius: 10 },
  },
  tiles: {
    ground: '#eeeef1',
    cover: { top: 9, right: '52%', left: '9%', height: 36, borderRadius: 8 },
    name: {
      top: 9,
      right: '9%',
      left: '52%',
      height: 36,
      borderRadius: 8,
      backgroundColor: '#ffffff',
    },
  },
  horizon: {
    cover: { height: 58 },
    name: { top: 36, backgroundColor: '#ffffff' },
    button: { height: 12 },
  },
  creator: {
    name: { right: '26%', left: '26%' },
    button: { bottom: 7, height: 24 },
  },
  professional: {
    cover: { height: 9 },
    name: { top: 22, right: '46%' },
    button: { borderRadius: 4 },
  },
};
function Mini({ style, colour }: { style: StudioStyleId; colour: string }) {
  const { ground, cover, name, button } = SHAPES[style];
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        {
          backgroundColor:
            ground ?? (style === 'signboard' ? colour : '#ffffff'),
        },
      ]}
    >
      {cover !== null && (
        <View style={[styles.miniCover, { backgroundColor: colour }, cover]} />
      )}
      <View style={[styles.miniName, name]} />
      <View style={[styles.miniButton, { backgroundColor: colour }, button]} />
    </View>
  );
}

const styles = StyleSheet.create({
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  miniCover: { position: 'absolute', top: 0, left: 0, right: 0, height: 32 },
  miniName: {
    position: 'absolute',
    top: 42,
    left: '12%',
    right: '34%',
    height: 9,
    borderRadius: 4,
    backgroundColor: '#0b0b0b',
  },
  miniButton: {
    position: 'absolute',
    left: '12%',
    right: '12%',
    bottom: 9,
    height: 18,
    borderRadius: 12,
  },
});
