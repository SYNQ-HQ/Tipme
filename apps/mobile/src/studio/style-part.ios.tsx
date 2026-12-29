import { ScrollView, StyleSheet, View } from 'react-native';
import {
  CLASSIC_PURPLE,
  STUDIO_FREE_STYLES,
  STUDIO_STYLES,
  STUDIO_STYLE_IDS,
  TEMPLATE_COPY,
  fixedAccent,
  type StudioMode,
  type StudioStyleId,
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
  tipChoices,
  withLinkLabel,
  withTipLabel,
} from '@/app/dashboard/studio/template-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { pageColourChoices } from '@/lib/poster-studio';
import { Icon, type IconName } from '~/ui/icon';
import { ListRow, Section } from '~/ui/list';
import { Chips, Problem, Slip } from '~/ui/parts';
import { buzz, Press } from '~/ui/press';
import { Pull } from '~/ui/pull';
import { useTheme } from '~/ui/theme';
import { Tile, TileRow } from '~/ui/tiles';
import { say } from '~/ui/toast';
import { FONT, MONEY_FONT, Txt } from '~/ui/type';

const LINKS = '/dashboard/settings/links';
const MODES: readonly StudioMode[] = ['light', 'dark', 'auto'];
const PRO_STYLES = STUDIO_STYLE_IDS.filter(
  (id) => !STUDIO_FREE_STYLES.includes(id),
);
/** A style in two letters, as the page writes a name: its ground, its ink and its own letters. */
const LETTERS: Record<
  StudioStyleId,
  readonly [ground: string, ink: string, font: string]
> = {
  classic: ['#f3f2ee', '#000000', FONT[800]],
  clear: ['#f5f5f7', '#1d1d1f', MONEY_FONT[600]],
  journal: ['#ffffff', '#1c1b1a', 'Georgia-Bold'],
  linen: ['#f6f1e8', '#2b2520', 'Georgia-Bold'],
  stage: ['#0f0f12', '#f4f4f6', FONT[700]],
  signboard: ['#faf8f3', '#17150f', FONT[800]],
  sprint: ['#ffffff', '#111111', MONEY_FONT[700]],
  tiles: ['#eeeef1', '#1d1d1f', MONEY_FONT[600]],
  horizon: ['#ffffff', '#171a20', MONEY_FONT[500]],
  creator: ['#f7f5fc', '#17131f', FONT[800]],
  professional: ['#f2efea', '#16151a', MONEY_FONT[500]],
};

/** Style: how the page looks, its colour, light or dark, and templates. */
export function StylePart({
  editor,
  onTemplates,
}: {
  editor: StudioEditorModel;
  onTemplates: () => void;
}) {
  const t = useTheme();
  const { draft, studio, proStyle, style: now } = editor;
  const template = shownTemplate(draft);
  const hidden = hiddenTemplateLine(draft);
  const tile = (style: StudioStyleId) => {
    const [ground, ink, font] = LETTERS[style];
    return (
      <Tile
        key={style}
        name={STUDIO_STYLES[style].name}
        label={styleCardLabel(style)}
        picked={draft.style === style}
        ground={ground}
        onPick={() => {
          if (draft.style !== style)
            studio.change(withStyle(draft, style, editor.coverChoice));
        }}
      >
        <Txt
          color={ink}
          maxFontSizeMultiplier={1}
          style={[styles.letters, { fontFamily: font }]}
        >
          Aa
        </Txt>
      </Tile>
    );
  };
  return (
    <>
      {studio.templateNotice && <Slip>{studio.templateNotice}</Slip>}
      {hidden && <Slip>{hidden}</Slip>}
      <TileRow name="Free" label="Free styles">
        {STUDIO_FREE_STYLES.map(tile)}
      </TileRow>
      <TileRow name="Pro" label="Pro styles">
        {PRO_STYLES.map(tile)}
      </TileRow>
      {proStyle && studio.previewing && (
        <Txt kind="tiny" color={t.cardQuiet} style={styles.foot}>
          {`${now.name} comes with Pro. You can look, but it won’t be saved.`}
        </Txt>
      )}
      <StarterOffer editor={editor} />
      <Colour editor={editor} />
      <View style={styles.mode}>
        <Chips
          label="Light or dark"
          fill
          value={draft.mode}
          options={MODES.map((mode) => ({ id: mode, label: MODE_LABEL[mode] }))}
          onChange={(mode) => {
            if (draft.mode !== mode) studio.change(withMode(draft, mode));
          }}
        />
      </View>
      <PageWords editor={editor} />
      <Section>
        <ListRow
          title="Start from a template"
          value={template ? TEMPLATE_COPY.name[template.id] : undefined}
          chev
          onPress={onTemplates}
        />
      </Section>
    </>
  );
}

/** A few empty blocks to fill in, offered on a page with none. */
export function StarterOffer({ editor }: { editor: StudioEditorModel }) {
  const { starter } = editor;
  if (!starter) return null;
  return (
    <View style={styles.starter}>
      <Section foot={starterLine(starter.count)}>
        <ListRow title={starter.title} ink="link" onPress={starter.onStart} />
        <ListRow
          title={STARTER_DISMISS}
          ink="quiet"
          onPress={starter.onDismiss}
        />
      </Section>
    </View>
  );
}

function Colour({ editor }: { editor: StudioEditorModel }) {
  const { draft, plan, studio, photoAccent } = editor;
  const hasAvatar = studio.context.hasAvatar;
  const note = accentNote(draft, { plan, hasAvatar, photoAccent });
  const chosen = selectedAccent(draft);
  // What the check found about the colour, beside the colour.
  const unreadable = studio.check.issues.filter(
    (issue) => issue.at.row === 'accent' && issue.rule !== 'pro-only',
  );
  return (
    <>
      <Dots name="Colour">
        {pageColourChoices(draft.style, plan, hasAvatar).map((c) => {
          const photo = c.fill === null || c.value === 'photo';
          return (
            <Dot
              key={c.value ?? 'tipme-purple'}
              name={photo ? 'From your photo' : c.name}
              fill={photo ? null : c.fill}
              icon={photo ? (c.disabled ? 'lock' : 'camera') : undefined}
              // The tick in the colour's own label ink (Amber's is dark).
              ink={
                photo || c.value === 'photo'
                  ? undefined
                  : c.value === null
                    ? CLASSIC_PURPLE.light.label
                    : fixedAccent(c.value).light.label
              }
              on={c.value === chosen}
              onPress={() => {
                if (c.disabled) {
                  if (note) say(note);
                } else if (c.value !== chosen)
                  studio.change(withAccent(draft, c.value));
              }}
            />
          );
        })}
      </Dots>
      {unreadable.map((issue) => (
        <Problem key={`${issue.rule}-${issue.message}`}>
          {issue.message}
        </Problem>
      ))}
    </>
  );
}

/** A row of colours that slides, each with its name for a screen reader. */
export function Dots({
  name,
  children,
}: {
  name: string;
  children: React.ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={styles.colour}>
      <Txt
        kind="small"
        weight={600}
        color={t.cardQuiet}
        accessibilityRole="header"
      >
        {name}
      </Txt>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="radiogroup"
        accessibilityLabel={name}
        style={styles.dotRow}
        contentContainerStyle={styles.dots}
      >
        {children}
      </ScrollView>
    </View>
  );
}
export function Dot({
  name,
  fill,
  icon,
  ink,
  on,
  onPress,
}: {
  name: string;
  /** None to show: an icon stands for it. */
  fill: string | null;
  icon?: IconName;
  ink?: string;
  on: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Press
      accessibilityRole="radio"
      accessibilityLabel={name}
      accessibilityState={{ checked: on }}
      onPress={() => {
        if (!on) buzz.step();
        onPress();
      }}
      style={[styles.dotRing, { borderColor: on ? t.link : 'transparent' }]}
    >
      <View style={[styles.dot, { backgroundColor: fill ?? t.tile }]}>
        {icon ? (
          <Icon name={icon} color={t.ink} size={16} />
        ) : (
          on && ink && <Icon name="check" color={ink} size={15} width={3} />
        )}
      </View>
    </Press>
  );
}

/** The words a template lets the page say: the Tip button, and each link. */
function PageWords({ editor }: { editor: StudioEditorModel }) {
  const { draft, plan, studio, shownLinks } = editor;
  if (plan !== 'pro' || !shownTemplate(draft)) return null;
  return (
    <Section name="Words on your page">
      <Choice
        title="Tip button"
        options={tipChoices(draft).map((one) => ({
          label: one.text,
          on: one.chosen,
          onPress: () => studio.update((doc) => withTipLabel(doc, one.value)),
        }))}
      />
      {linkRowChoices(draft, shownLinks).map((row) => (
        <Choice
          key={row.url}
          title={row.selectName}
          options={row.options.map((one) => ({
            label: one.text,
            on: one.value === row.chosen,
            onPress: () =>
              studio.update((doc) => withLinkLabel(doc, row.url, one.value)),
          }))}
        />
      ))}
      {suggestedEmptyRows(draft, shownLinks).map((label) => (
        <ListRow
          key={label}
          title={TEMPLATE_UI.addYourLink(TEMPLATE_COPY.link[label])}
          ink="link"
          href={LINKS}
        />
      ))}
    </Section>
  );
}

/** One of a few words, in the phone's own menu. */
function Choice({
  title,
  options,
}: {
  title: string;
  options: readonly { label: string; on: boolean; onPress: () => void }[];
}) {
  const t = useTheme();
  return (
    <Pull
      groups={[
        options.map((one) => ({
          ...one,
          onPress: () => {
            if (!one.on) one.onPress();
          },
        })),
      ]}
    >
      <ListRow
        title={title}
        value={options.find((one) => one.on)?.label}
        role="button"
        end={
          <View style={styles.updown}>
            <Icon name="updown" color={t.cardQuiet} size={12} width={3} />
          </View>
        }
      />
    </Pull>
  );
}

const styles = StyleSheet.create({
  letters: { fontSize: 32, lineHeight: 42 },
  foot: { marginTop: 6 },
  starter: { marginTop: 16, marginBottom: -8 },
  colour: { gap: 4, marginTop: 14 },
  dotRow: { marginHorizontal: -16, flexGrow: 0 },
  dots: { gap: 2, paddingHorizontal: 11 },
  dotRing: { padding: 2.5, borderWidth: 2.5, borderRadius: 24 },
  dot: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#88888866',
  },
  mode: { marginTop: 18, marginBottom: 18 },
  updown: { marginLeft: -4 },
});
