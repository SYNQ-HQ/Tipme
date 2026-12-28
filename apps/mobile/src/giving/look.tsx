import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import {
  accentValues,
  STUDIO_ACCENTS,
  STUDIO_STYLE_IDS,
  STUDIO_STYLES,
  type GivingBranchRow,
  type GivingCategoryRow,
  type GivingOrganisationDetail,
  type StudioCuratedAccentId,
  type StudioStyleId,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { branchesInForce } from '@tipme/domain';
import {
  ACCENTS,
  useGivingLook,
} from '@/app/dashboard/giving/sections/use-giving-look';
import { useOnline } from '@/components/use-online';
import { usePrivateLogo } from '@/lib/business/logo';
import { givingImagePreviewPath } from '@/lib/giving/setup-api';
import { moodLine } from '@/lib/redesign-giving-details';
import { whyNot } from '@/lib/redesign-giving-start';
import { Logo } from '~/ui/avatar';
import { Icon } from '~/ui/icon';
import { Panel, Problem, Slip } from '~/ui/parts';
import { Button, buzz, Press } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { BRAND, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { CategoryIcon } from './category-icon';
import type { Opened } from './page';
import { Acts, Caption, Soft } from './parts';
import { placeOf } from './places';

type Choice = { style: StudioStyleId; accent: StudioCuratedAccentId | null };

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
      <Preview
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

/**
 * The top of the giving page in this look: who it is for, and the first thing someone giving is asked. A
 * picture of it, so nothing in it can be pressed and a screen reader has the words under it instead.
 */
function Preview({
  organisation,
  categories,
  branches,
  look,
}: {
  organisation: GivingOrganisationDetail;
  categories: GivingCategoryRow[];
  branches: GivingBranchRow[];
  look: Choice;
}) {
  const { id, name, logoPath, coverPath, status } = organisation;
  const logo = usePrivateLogo(givingImagePreviewPath(id, 'logo'), logoPath);
  const cover = usePrivateLogo(givingImagePreviewPath(id, 'cover'), coverPath);
  const mode = STUDIO_STYLES[look.style].naturalMode;
  const { bg, card, line, fg, fg2 } = STUDIO_STYLES[look.style].neutrals[mode];
  const { fill, label } = accentValues(look.style, look.accent, mode);
  // Where they give comes first while there are branches to choose.
  const places = branchesInForce(organisation)
    ? branches.filter((branch) => !branch.closed)
    : [];
  const shown = categories.filter(
    (one) => !one.hidden && !one.archived && !one.branchId,
  );
  const ink = { color: fg };
  return (
    <View
      testID="giving-look-preview"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.page, { backgroundColor: bg, borderColor: line }]}
    >
      {cover && (
        <Image source={cover} style={styles.cover} contentFit="cover" />
      )}
      <View style={styles.inner}>
        <View style={styles.who}>
          <Logo name={name} src={logo} size={56} />
          <View style={styles.grow}>
            <Txt kind="lead" {...ink}>
              {name}
            </Txt>
            {status === 'verified' && (
              <View style={styles.badge}>
                <Icon name="check" size={14} color={fg2} />
                <Txt kind="tiny" weight={600} color={fg2}>
                  {GIVING_COPY.verified}
                </Txt>
              </View>
            )}
          </View>
        </View>
        <Txt kind="card" {...ink}>
          {places.length > 0
            ? GIVING_COPY.page.branchQuestion
            : GIVING_COPY.whatToGive}
        </Txt>
        {places.map((branch) => (
          <View
            key={branch.id}
            style={[styles.line, { backgroundColor: card, borderColor: line }]}
          >
            <Txt weight={700} {...ink}>
              {branch.name}
            </Txt>
            <Txt kind="tiny" color={fg2}>
              {branch.city}
            </Txt>
          </View>
        ))}
        {places.length === 0 && (
          <View style={styles.purposes}>
            {shown.map((one) => (
              <View
                key={one.id}
                style={[
                  styles.purpose,
                  { backgroundColor: card, borderColor: line },
                ]}
              >
                <View style={[styles.face, { backgroundColor: fill }]}>
                  <CategoryIcon icon={one.icon} color={label} size={20} />
                </View>
                <Txt kind="small" weight={700} {...ink}>
                  {one.name}
                </Txt>
              </View>
            ))}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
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
  page: { overflow: 'hidden', borderRadius: 28, borderWidth: 1 },
  cover: { width: '100%', aspectRatio: 3 },
  inner: { padding: 18, gap: 12 },
  who: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  line: { padding: 14, borderRadius: 16, borderWidth: 1 },
  purposes: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  purpose: {
    flexBasis: '45%',
    flexGrow: 1,
    gap: 10,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  face: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
