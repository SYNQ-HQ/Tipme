import { Image } from 'expo-image';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Ask } from '~/ui/ask';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  accentValues,
  STUDIO_ACCENTS,
  STUDIO_STYLE_IDS,
  STUDIO_STYLES,
} from '@tipme/contracts';
import {
  ACCENTS,
  useGivingLook,
} from '@/app/dashboard/giving/sections/use-giving-look';
import { useGivingImage } from '@/app/dashboard/giving/sections/use-giving-profile';
import { ImagePicker } from '@/components/image-picker/image-picker';
import { useOnline } from '@/components/use-online';
import { whyNot } from '@/lib/redesign-giving-start';
import { Designing } from '~/pad/designing';
import { OnPhone } from '~/pad/phone';
import { usePad } from '~/pad/room';
import { Flow } from '~/shell/flow';
import { useSheetLeave } from '~/shell/sheet-leave';
import { GROUND, Letters } from '~/studio/letters';
import { Icon } from '~/ui/icon';
import { ListRow, Section } from '~/ui/list';
import { Problem } from '~/ui/parts';
import { buzz } from '~/ui/press';
import { Pull } from '~/ui/pull';
import { Offline } from '~/ui/screen';
import { OnSheet, useTheme } from '~/ui/theme';
import { Dot, Dots, Tile, TileRow } from '~/ui/tiles';
import { say, Toasts } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { LookPreview } from './look-preview';
import { inGiving, type InGiving } from './place';

/**
 * The look of the giving page: its top above, and the styles and colours that change it below. On Free any
 * style can be looked at; only Classic is theirs.
 */
export const Look = inGiving(
  'Design',
  (here) => (
    <OnSheet value>
      <Drawn {...here} />
    </OnSheet>
  ),
  { part: 'details' },
);

function Drawn({ organisation, page }: InGiving) {
  const online = useOnline();
  const pad = usePad();
  const { onChange } = page;
  const look = useGivingLook({ organisation, onChange });
  const { pro, choice, busy, save, unchanged } = look;
  const locked = !pro && choice.style !== 'classic';
  const unsaved = pro && !unchanged;
  const away = useSheetLeave(busy || unsaved, '/dashboard/giving/page');
  const leave = () => {
    if (busy) return;
    if (!unsaved) return away();
    Ask.alert('Discard changes?', undefined, [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: away },
    ]);
  };
  const submit = async () => {
    if (!(await save())) return;
    buzz.done();
    say(
      organisation.status === 'pending'
        ? 'Saved'
        : 'Saved. Your page shows it now',
    );
    away();
  };
  return (
    <Flow
      onBack={() => undefined}
      leave={{ label: 'Close', icon: 'xmark', onPress: leave }}
      pages={[
        {
          key: 'look',
          title: 'Design',
          small: true,
          solid: !pad,
          held: busy,
          acts: [
            {
              label: 'Save',
              words: true,
              main: true,
              disabled: locked || unchanged || busy || !online,
              onPress: () => void submit(),
            },
          ],
          body: <Main organisation={organisation} page={page} look={look} />,
        },
      ]}
    />
  );
}

function Main({
  organisation,
  page,
  look,
}: Pick<InGiving, 'organisation' | 'page'> & {
  look: ReturnType<typeof useGivingLook>;
}) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const pad = usePad();
  const { pro, choice, setChoice, categories, branches, line } = look;
  const { name } = STUDIO_STYLES[choice.style];
  const words = [
    !pro &&
      (choice.style === 'classic'
        ? 'Other styles and colours come with Giving Pro.'
        : `${name} comes with Giving Pro. You can look, but it won’t be saved.`),
    organisation.status === 'pending' &&
      'People see your page once TipMe has checked you.',
  ]
    .filter(Boolean)
    .join(' ');
  const shown = (whole: boolean) => (
    <LookPreview
      organisation={organisation}
      categories={categories}
      branches={branches}
      look={choice}
      whole={whole}
    />
  );
  const choices = (
    <ScrollView
      contentContainerStyle={[
        styles.part,
        { paddingBottom: insets.bottom + 24 },
      ]}
    >
      <Offline words="Offline. Changes can’t be saved now." />
      <Problem>
        {line.tone === 'error' && line.text
          ? `We couldn’t save it. ${whyNot(line.text)}`
          : null}
      </Problem>
      <TileRow name="Style">
        {STUDIO_STYLE_IDS.map((style) => (
          <Tile
            key={style}
            name={STUDIO_STYLES[style].name}
            label={`${STUDIO_STYLES[style].name}${!pro && style !== 'classic' ? ', comes with Giving Pro' : ''}`}
            picked={style === choice.style}
            ground={GROUND[style]}
            onPick={() => setChoice((was) => ({ ...was, style }))}
          >
            <Letters style={style} />
          </Tile>
        ))}
      </TileRow>
      {words !== '' && (
        <Txt
          kind="tiny"
          color={t.cardQuiet}
          accessibilityLiveRegion="polite"
          style={styles.words}
        >
          {words}
        </Txt>
      )}
      {pro && (
        <Dots name="Colour">
          {[null, ...ACCENTS].map((accent) => {
            const { fill, label } = accent
              ? STUDIO_ACCENTS[accent].light
              : accentValues(choice.style, null, 'light');
            return (
              <Dot
                key={accent ?? 'own'}
                name={accent ? STUDIO_ACCENTS[accent].name : 'The style’s own'}
                fill={fill}
                ink={label}
                picked={accent === choice.accent}
                onPress={() => setChoice((was) => ({ ...was, accent }))}
              />
            );
          })}
        </Dots>
      )}
      <View style={styles.cover}>
        <Cover organisation={organisation} page={page} />
      </View>
    </ScrollView>
  );
  if (pad)
    return (
      <Designing
        shown={(top) => <OnPhone top={top}>{() => shown(true)}</OnPhone>}
      >
        {choices}
      </Designing>
    );
  return (
    <View style={[styles.fill, { backgroundColor: t.ground }]}>
      <View style={styles.above}>{shown(false)}</View>
      <View style={[styles.panel, { backgroundColor: t.ground }]}>
        {choices}
      </View>
      <Toasts />
    </View>
  );
}

/** The cover is kept as soon as it is chosen, whatever the style. */
function Cover({
  organisation,
  page,
}: Pick<InGiving, 'organisation' | 'page'>) {
  const t = useTheme();
  const { key, shown, busy, save } = useGivingImage({
    organisation,
    onChange: page.onChange,
    kind: 'cover',
  });
  return (
    <ImagePicker
      kind="cover"
      hasImage={Boolean(key)}
      tile={
        shown ? (
          <Image source={shown} style={styles.small} contentFit="cover" />
        ) : (
          <Icon name="photo" color={t.link} size={22} />
        )
      }
      limits=""
      disabled={busy}
      onSave={async (picture) => {
        const saved = await save(picture);
        if (saved.ok) say('Cover saved');
        return saved;
      }}
      around={(picture, { choose, take, saving }) => (
        <Section>
          <Pull
            groups={[
              [
                { label: 'Choose photo', icon: 'photo', onPress: choose },
                { label: 'Take photo', icon: 'camera', onPress: take },
              ],
            ]}
          >
            <ListRow
              title="Cover photo"
              value={saving || busy ? 'Saving…' : undefined}
              role="button"
              end={picture}
            />
          </Pull>
        </Section>
      )}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  above: { height: 320, overflow: 'hidden', padding: 16 },
  // It rises over the foot of the page above it.
  panel: {
    flex: 1,
    marginTop: -26,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderCurve: 'continuous',
    boxShadow: '0 -1px 12px #0000001f',
  },
  part: { paddingHorizontal: 16, paddingTop: 6 },
  words: { marginTop: 8, marginHorizontal: 4 },
  cover: { marginTop: 18 },
  small: { width: 60, height: 24, borderRadius: 6 },
});
