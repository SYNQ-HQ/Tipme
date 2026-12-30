import { StyleSheet, View } from 'react-native';
import {
  accentValues,
  STUDIO_ACCENTS,
  STUDIO_STYLE_IDS,
  STUDIO_STYLES,
  type StudioCuratedAccentId,
} from '@tipme/contracts';
import {
  ACCENTS,
  useGivingLook,
} from '@/app/dashboard/giving/sections/use-giving-look';
import { useOnline } from '@/components/use-online';
import { moodLine } from '@/lib/redesign-giving-details';
import { whyNot } from '@/lib/redesign-giving-start';
import { Icon } from '~/ui/icon';
import { Panel, Problem, Slip } from '~/ui/parts';
import { Button, buzz, Press } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { BRAND, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { LookPreview, type Choice } from './look-preview';
import type { Opened } from './page';
import { Acts, Caption, Soft } from './parts';
import { placeOf } from './places';

/**
 * The look of the giving page: the styles and colours, with the page under them changing at each tap. On
 * Free any style can be looked at; only Classic is theirs.
 */
export function GivingLook({ organisation, page }: Opened) {
  const t = useTheme();
  const { onChange } = page;
  const {
    pro,
    choice,
    setChoice,
    categories,
    branches,
    line,
    busy,
    save,
    unchanged,
  } = useGivingLook({ organisation, onChange });
  const online = useOnline();
  const locked = !pro && choice.style !== 'classic';
  const submit = async () => {
    if (await save()) say('Saved. Your page shows it now');
  };
  return (
    <Screen title="The look of your page" testID="giving-look">
      <Panel title="Style">
        <Soft>{moodLine(choice.style)}</Soft>
        <View
          style={styles.tiles}
          accessibilityRole="radiogroup"
          accessibilityLabel="Style"
        >
          {STUDIO_STYLE_IDS.map((style) => {
            const on = style === choice.style;
            const forPro = !pro && style !== 'classic';
            return (
              <Press
                key={style}
                accessibilityRole="radio"
                accessibilityLabel={`${STUDIO_STYLES[style].name}${forPro ? ', comes with Giving Pro' : ''}`}
                accessibilityState={{ checked: on }}
                onPress={() => {
                  buzz.step();
                  setChoice((was) => ({ ...was, style }));
                }}
                style={styles.tile}
              >
                <Mini style={style} accent={choice.accent} on={on} />
                <Txt
                  kind="small"
                  weight={on ? 700 : 600}
                  color={t.sheetInk}
                  center
                >
                  {STUDIO_STYLES[style].name}
                </Txt>
                {forPro && (
                  <View style={styles.pro}>
                    <Txt
                      kind="tiny"
                      weight={700}
                      color={BRAND.white}
                      style={styles.proWord}
                    >
                      Pro
                    </Txt>
                  </View>
                )}
              </Press>
            );
          })}
        </View>
        {pro ? (
          <Colours
            value={choice.accent}
            onChange={(accent) => setChoice((was) => ({ ...was, accent }))}
          />
        ) : (
          <Soft>Colours come with Giving Pro.</Soft>
        )}
        {locked && (
          <Slip
            on="sheet"
            title={`${STUDIO_STYLES[choice.style].name} comes with Giving Pro.`}
          >
            <Soft>You can look, but it won’t be saved.</Soft>
            {organisation.role === 'owner' && (
              <Acts>
                <Button
                  label="See Giving Pro"
                  small
                  href={placeOf(organisation.id, 'plan')}
                />
              </Acts>
            )}
          </Slip>
        )}
        <Problem>
          {line.tone === 'error' && line.text
            ? `We couldn’t save it. ${whyNot(line.text)}`
            : null}
        </Problem>
        {!locked && (
          <Button
            label="Save look"
            kind="purple"
            full
            busy={busy}
            disabled={unchanged || !online}
            onPress={() => void submit()}
            style={styles.save}
          />
        )}
      </Panel>
      <LookPreview
        organisation={organisation}
        categories={categories}
        branches={branches}
        look={choice}
      />
      <Caption>
        {organisation.status === 'pending'
          ? 'People see it once TipMe verifies you.'
          : 'The top of your page, as people see it.'}
      </Caption>
    </Screen>
  );
}

/** A style in small: its page, its picture's place, a line of words and its button. */
function Mini({ style, accent, on }: Choice & { on: boolean }) {
  const t = useTheme();
  const mode = STUDIO_STYLES[style].naturalMode;
  const { bg, fg } = STUDIO_STYLES[style].neutrals[mode];
  const { fill } = accentValues(style, accent, mode);
  const sign = style === 'signboard';
  return (
    <View
      style={[
        styles.mini,
        {
          backgroundColor: sign ? fill : bg,
          borderColor: on ? t.sheetLink : t.sheetLine,
          borderWidth: on ? 3 : 1,
        },
      ]}
    >
      {!sign && <View style={[styles.miniTop, { backgroundColor: fill }]} />}
      <View
        style={[styles.miniLine, { backgroundColor: sign ? BRAND.white : fg }]}
      />
      <View
        style={[styles.miniGo, { backgroundColor: sign ? BRAND.white : fill }]}
      />
    </View>
  );
}

function Colours({
  value,
  onChange,
}: {
  value: StudioCuratedAccentId | null;
  onChange: (accent: StudioCuratedAccentId | null) => void;
}) {
  const t = useTheme();
  return (
    <View
      style={styles.colours}
      accessibilityRole="radiogroup"
      accessibilityLabel="Colour"
    >
      <Txt kind="strong" color={t.sheetInk}>
        Colour
      </Txt>
      <View style={styles.dots}>
        {[null, ...ACCENTS].map((accent) => {
          const on = accent === value;
          const colour = accent ? STUDIO_ACCENTS[accent].light : null;
          return (
            <Press
              key={accent ?? 'own'}
              accessibilityRole="radio"
              accessibilityLabel={
                accent ? STUDIO_ACCENTS[accent].name : 'The style’s own'
              }
              accessibilityState={{ checked: on }}
              onPress={() => {
                buzz.step();
                onChange(accent);
              }}
              style={[
                styles.ring,
                { borderColor: on ? t.sheetLink : 'transparent' },
              ]}
            >
              <View
                style={[
                  styles.dot,
                  { backgroundColor: colour?.fill ?? t.sheetTile },
                ]}
              >
                {on ? (
                  <Icon
                    name="check"
                    size={20}
                    color={colour?.label ?? t.sheetInk}
                  />
                ) : (
                  !accent && (
                    <Txt kind="tiny" weight={700} color={t.sheetInk}>
                      Own
                    </Txt>
                  )
                )}
              </View>
            </Press>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 14 },
  tile: { width: '30%', flexGrow: 1, minWidth: 88, gap: 6 },
  mini: { height: 84, overflow: 'hidden', borderRadius: 16, padding: 10 },
  miniTop: { position: 'absolute', top: 0, left: 0, right: 0, height: 28 },
  miniLine: { width: '66%', height: 8, borderRadius: 4, marginTop: 28 },
  miniGo: { height: 16, borderRadius: 8, marginTop: 'auto' },
  pro: {
    position: 'absolute',
    top: 8,
    right: 8,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: BRAND.black,
  },
  proWord: { fontSize: 13, lineHeight: 20 },
  colours: { marginTop: 20, gap: 8 },
  dots: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  ring: { padding: 3, borderWidth: 3, borderRadius: 28 },
  dot: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  save: { marginTop: 18 },
});
