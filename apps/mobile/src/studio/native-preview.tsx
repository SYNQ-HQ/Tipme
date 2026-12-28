import { Image } from 'expo-image';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  useColorScheme,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import {
  SOCIAL_PLATFORMS,
  STUDIO_STYLES,
  TEMPLATE_COPY,
  linkKey,
  resolveCover,
  resolveStudio,
  studioTokens,
  type ResolvedCover,
  type StudioBlock,
  type StudioImage,
  type StudioTokenMap,
} from '@tipme/contracts';
import { KIND_LABEL } from '@/app/dashboard/studio/blocks-model';
import { previewCover } from '@/app/dashboard/studio/preview-cover';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import type { PreviewSpot } from '@/app/studio-preview/preview-message';
import { classicTokens } from '@/components/studio-styles/classic-tokens';
import { modeTokens } from '@/components/studio-styles/style-tokens';
import { formatNaira } from '@/lib/demo-amount';
import { isOwnCoverPath } from '@/lib/own-cover';
import { templateViewFor, tipWordsFor } from '@/lib/public-studio';
import { usePrivatePhoto } from '@/lib/use-private-photo';
import { CoverPicture } from '~/settings/cover-picture';
import { Avatar } from '~/ui/avatar';
import { FONT, MONEY_FONT, Txt } from '~/ui/type';
import { Thumb } from './bits';
import { lagosToday } from './preview-payload';

/** The page's own colours, by the names its styles use. */
type Paint = Record<
  | 'bg'
  | 'card'
  | 'el2'
  | 'fg'
  | 'fg2'
  | 'line'
  | 'acc'
  | 'accLabel'
  | 'accText',
  string
> &
  StudioTokenMap;
/** The corners of a style's button and cards, as its tile in Look draws them. */
const CORNERS: Partial<Record<string, number>> = {
  clear: 12,
  journal: 14,
  linen: 8,
  professional: 8,
  sprint: 4,
};

const at = (spot: PreviewSpot) => spot.area ?? spot.block ?? '';

/**
 * The page as the draft has it, drawn by the app: its cover, words, colours and blocks in order, not each
 * style's own layout. For the demo, which has no website behind it, and for when the real one can't load.
 */
export function NativePreview({
  editor,
  size,
}: {
  editor: StudioEditorModel;
  size: { w: number; h: number };
}) {
  const { draft, profile, photoAccent, spots, go, onShown, shownLinks } =
    editor;
  const { images, draftCover } = editor.studio;
  const phoneDark = useColorScheme() === 'dark';
  const still = useReducedMotion();
  const doc = useMemo(() => resolveStudio(draft, lagosToday()), [draft]);
  const mode =
    doc.mode === 'dark' || (doc.mode === 'auto' && phoneDark)
      ? 'dark'
      : 'light';
  const paint = useMemo(() => {
    const both = studioTokens(doc.style, doc.accent, photoAccent);
    return (
      doc.style === 'classic'
        ? classicTokens(both[mode], mode, doc.accent === null)
        : modeTokens(doc.style, both, mode)
    ) as Paint;
  }, [doc.style, doc.accent, photoAccent, mode]);
  const radius = CORNERS[doc.style] ?? 18;

  // "Show me": where each part is, and the one asked for last.
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [tops] = useState(() => new Map<string, number>());
  const placed = (key: string) => (e: LayoutChangeEvent) =>
    void tops.set(key, e.nativeEvent.layout.y);
  const asked = useRef(go?.round ?? 0);
  useEffect(() => {
    if (!go || go.round === asked.current) return;
    asked.current = go.round;
    const { spot } = go;
    const drawn = spot.area
      ? true
      : draft.blocks.some((block) => block.id === spot.block);
    if (drawn)
      scroll.current?.scrollTo({
        y: Math.max(0, (tops.get(at(spot)) ?? 0) - 40),
        animated: !still,
      });
    onShown(spot, !drawn ? 'none' : spot.image ? 'block' : 'spot');
  }, [go, draft, onShown, still, tops]);
  const marks = (key: string) => {
    const here = spots.filter((spot) => at(spot) === key);
    return {
      ns: here.map((spot) => spot.n),
      lit: here.length > 0 && go !== null && at(go.spot) === key,
    };
  };

  const first = profile.displayName.split(/\s+/)[0] ?? profile.displayName;
  const view = templateViewFor({ document: doc }, { links: [...shownLinks] });
  const tip = tipWordsFor(view)?.line ?? 'Tip';
  const cover =
    previewCover(draftCover, profile) ??
    resolveCover({
      handle: profile.handle,
      coverPath: null,
      coverDesign: null,
      coverColour: null,
    });
  const card = {
    backgroundColor: paint.card,
    borderColor: paint.line,
    borderRadius: radius,
  };
  const banded = doc.style === 'signboard';
  const nameInk = banded ? paint.accLabel : paint.fg;
  return (
    <ScrollView
      ref={scroll}
      nestedScrollEnabled
      showsVerticalScrollIndicator={false}
      style={{ width: size.w, height: size.h, backgroundColor: paint.bg }}
      contentContainerStyle={styles.page}
    >
      <Marked {...marks('cover')} onLayout={placed('cover')} edge>
        <Cover
          kind={
            doc.cover === 'yours' &&
            cover.kind !== 'photo' &&
            STUDIO_STYLES[doc.style].needsPhoto
              ? 'gradient'
              : doc.cover
          }
          cover={cover}
          paint={paint}
        />
      </Marked>
      <View
        style={[
          styles.who,
          banded ? { backgroundColor: paint.acc } : styles.over,
        ]}
        onLayout={placed('name')}
      >
        <Avatar
          who={{
            name: profile.displayName,
            avatarPath: profile.avatarPath ?? null,
          }}
          size={64}
        />
        <Marked {...marks('name')}>
          <Words size={23} weight={800} color={nameInk}>
            {profile.displayName}
          </Words>
        </Marked>
        <Words size={13} color={banded ? paint.accLabel : paint.fg2}>
          {[`@${profile.handle}`, profile.role].filter(Boolean).join(' · ')}
        </Words>
        {profile.bioPublic && profile.bio && (
          <Words size={14} color={nameInk}>
            {profile.bio}
          </Words>
        )}
      </View>
      <View style={[styles.card, styles.tip, card]}>
        <Words size={15} weight={700} color={paint.fg}>
          {`Tip ${first}`}
        </Words>
        <View style={styles.amounts}>
          {(profile.tipAmounts?.presetsMinor ?? []).map((minor) => (
            <View
              key={minor}
              style={[
                styles.amount,
                { backgroundColor: paint.el2, borderRadius: radius },
              ]}
            >
              <Naira minor={minor} size={13} color={paint.fg} />
            </View>
          ))}
        </View>
        <View
          style={[
            styles.button,
            {
              backgroundColor: paint.tip ?? paint.deep ?? paint.acc,
              borderRadius: radius,
            },
          ]}
        >
          <Words
            size={15}
            weight={700}
            color={paint.tipFg ?? paint.deepLabel ?? paint.accLabel}
          >
            {tip}
          </Words>
        </View>
      </View>
      {shownLinks.map((link) => {
        const label = view?.rows.get(linkKey(link.url));
        return (
          <View key={link.url} style={[styles.card, styles.link, card]}>
            <Words size={14} weight={700} color={paint.fg}>
              {label
                ? TEMPLATE_COPY.link[label]
                : SOCIAL_PLATFORMS[link.platform].label}
            </Words>
          </View>
        );
      })}
      {doc.blocks.map((block) => (
        <Marked
          key={block.id}
          {...marks(block.id)}
          onLayout={placed(block.id)}
          block
        >
          <Block block={block} paint={paint} card={card} images={images} />
        </Marked>
      ))}
    </ScrollView>
  );
}

/** One size, whatever the phone's own is: this is a picture of a page, and nobody reads from it. */
const Words = ({
  size,
  weight = 500,
  color,
  children,
}: {
  size: number;
  weight?: keyof typeof FONT;
  color: string;
  children: string;
}) => (
  <Text
    allowFontScaling={false}
    style={{
      fontFamily: FONT[weight],
      fontSize: size,
      lineHeight: Math.round(size * 1.35),
      color,
    }}
  >
    {children}
  </Text>
);
/** A price on a public page: never the person's own money, so it is never hidden. */
const Naira = ({
  minor,
  size,
  color,
}: {
  minor: string;
  size: number;
  color: string;
}) => (
  <Text
    allowFontScaling={false}
    style={{ fontFamily: MONEY_FONT[700], fontSize: size, color }}
  >
    {formatNaira(minor)}
  </Text>
);

/** The numbers of what the check found here, and a ring while "Show me" points at it. */
function Marked({
  ns,
  lit,
  edge = false,
  block = false,
  onLayout,
  children,
}: {
  ns: readonly number[];
  lit: boolean;
  /** Runs to the screen's edge: the numbers sit inside it. */
  edge?: boolean;
  block?: boolean;
  onLayout?: (e: LayoutChangeEvent) => void;
  children: ReactNode;
}) {
  return (
    <View
      onLayout={onLayout}
      style={[block ? styles.block : null, lit ? styles.lit : null]}
    >
      {children}
      {ns.length > 0 && (
        <View style={[styles.marks, edge ? styles.marksIn : null]}>
          {ns.map((n) => (
            <View key={n} style={styles.mark}>
              <Txt
                kind="label"
                weight={700}
                color="#3d2600"
                allowFontScaling={false}
              >
                {n}
              </Txt>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function Cover({
  kind,
  cover,
  paint,
}: {
  kind: 'yours' | 'gradient' | 'plain';
  cover: ResolvedCover;
  paint: Paint;
}) {
  const id = useId();
  const own =
    kind === 'yours' && cover.kind === 'photo' && isOwnCoverPath(cover.path)
      ? cover.path
      : null;
  const photo = usePrivatePhoto(own, own ?? '');
  if (kind === 'plain')
    return <View style={[styles.cover, { backgroundColor: paint.el2 }]} />;
  if (kind === 'gradient')
    return (
      <Svg width="100%" height={COVER_TALL}>
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={paint.coverFrom ?? paint.acc} />
            <Stop offset="1" stopColor={paint.coverTo ?? paint.bg} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    );
  if (own)
    return (
      <View style={[styles.cover, { backgroundColor: paint.el2 }]}>
        {photo.state === 'ready' && (
          <Image
            source={photo.url}
            contentFit="cover"
            style={StyleSheet.absoluteFill}
          />
        )}
      </View>
    );
  return <CoverPicture cover={cover} style={styles.cover} />;
}

type Look = {
  paint: Paint;
  card: { backgroundColor: string; borderColor: string; borderRadius: number };
  images: readonly StudioImage[];
};
const dayOf = (date: string, part: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { ...part, timeZone: 'UTC' }).format(
    new Date(`${date}T00:00:00Z`),
  );

function Block({ block, paint, card, images }: Look & { block: StudioBlock }) {
  const boxed = [styles.card, card];
  /** An empty block keeps its place, so what the check says of it has somewhere to point. */
  const empty = (
    <View style={[boxed, styles.empty]}>
      <Words size={13} weight={600} color={paint.fg2}>
        {`Empty ${KIND_LABEL[block.kind].toLowerCase()}`}
      </Words>
    </View>
  );
  switch (block.kind) {
    case 'text':
      if (!block.text) return empty;
      return block.variant === 'heading' ? (
        <Words size={19} weight={800} color={paint.fg}>
          {block.text}
        </Words>
      ) : (
        <View style={boxed}>
          <Words size={14} color={paint.fg}>
            {block.text}
          </Words>
        </View>
      );
    case 'quote':
      return block.text ? (
        <View style={boxed}>
          <Words size={16} weight={700} color={paint.accText}>
            {`“${block.text}”`}
          </Words>
        </View>
      ) : (
        empty
      );
    case 'photo':
      return block.imageId ? (
        <View style={styles.gap}>
          <Thumb
            imageId={block.imageId}
            images={images}
            style={{
              width: '100%',
              height: 150,
              borderRadius: card.borderRadius,
              backgroundColor: paint.el2,
            }}
          />
          {block.caption && (
            <Words size={12} color={paint.fg2}>
              {block.caption}
            </Words>
          )}
        </View>
      ) : (
        empty
      );
    case 'gallery':
      return block.images.length ? (
        <View style={styles.gallery}>
          {block.images.map((image, i) => (
            <Thumb
              key={`${image.imageId}-${i}`}
              imageId={image.imageId}
              images={images}
              size={76}
              style={{ backgroundColor: paint.el2 }}
            />
          ))}
        </View>
      ) : (
        empty
      );
    case 'video':
      return block.url ? (
        <View style={[boxed, styles.video, { backgroundColor: paint.el2 }]}>
          <Words size={14} weight={700} color={paint.fg}>
            {block.caption || 'Video'}
          </Words>
        </View>
      ) : (
        empty
      );
    case 'services':
      return block.items.length ? (
        <View style={[boxed, styles.gap]}>
          {block.items.map((item, i) => (
            <View key={i} style={styles.line}>
              <View style={styles.grow}>
                <Words size={14} weight={700} color={paint.fg}>
                  {item.name}
                </Words>
                {item.detail && (
                  <Words size={12} color={paint.fg2}>
                    {item.detail}
                  </Words>
                )}
              </View>
              <View style={styles.price}>
                {item.from && (
                  <Words size={12} color={paint.fg2}>
                    from
                  </Words>
                )}
                <Naira minor={item.priceMinor} size={14} color={paint.fg} />
              </View>
            </View>
          ))}
          <Words size={11} color={paint.fg2}>
            Prices are for information. Tips here are a gift, not a payment for
            a service.
          </Words>
        </View>
      ) : (
        empty
      );
    case 'events':
      return block.items.length ? (
        <View style={[boxed, styles.gap]}>
          {block.items.map((item, i) => (
            <View key={i} style={styles.line}>
              <View style={styles.day}>
                <Words size={11} weight={700} color={paint.accText}>
                  {dayOf(item.date, { month: 'short' })}
                </Words>
                <Words size={18} weight={800} color={paint.fg}>
                  {dayOf(item.date, { day: 'numeric' })}
                </Words>
              </View>
              <View style={styles.grow}>
                <Words size={14} weight={700} color={paint.fg}>
                  {item.title}
                </Words>
                <Words size={12} color={paint.fg2}>
                  {[item.time, item.place, item.note]
                    .filter(Boolean)
                    .join(' · ')}
                </Words>
              </View>
            </View>
          ))}
        </View>
      ) : (
        empty
      );
    case 'supporters':
      return null;
  }
}

const COVER_TALL = 104;
const styles = StyleSheet.create({
  page: { paddingBottom: 24 },
  cover: { width: '100%', height: COVER_TALL },
  who: { paddingHorizontal: 16, paddingBottom: 12, gap: 5 },
  over: { marginTop: -32 },
  card: { padding: 14, borderWidth: 1 },
  tip: { marginHorizontal: 16, gap: 10 },
  amounts: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  amount: { paddingHorizontal: 11, paddingVertical: 8 },
  button: { alignItems: 'center', paddingVertical: 12 },
  link: { marginHorizontal: 16, marginTop: 8, paddingVertical: 11 },
  block: { marginTop: 14, marginHorizontal: 16 },
  lit: { outlineWidth: 3, outlineColor: '#ffb020', outlineOffset: 2 },
  marks: {
    position: 'absolute',
    top: -8,
    left: -8,
    flexDirection: 'row',
    gap: 4,
  },
  marksIn: { top: 8, left: 8 },
  mark: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#ffd48a',
  },
  empty: { borderStyle: 'dashed', alignItems: 'center' },
  gap: { gap: 10 },
  gallery: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  video: { minHeight: 110, justifyContent: 'flex-end' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1, minWidth: 0 },
  price: { alignItems: 'flex-end' },
  day: { width: 34, alignItems: 'center' },
});
