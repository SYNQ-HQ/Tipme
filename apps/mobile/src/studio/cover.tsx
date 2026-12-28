import { useId, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, {
  Defs,
  LinearGradient,
  Pattern,
  Rect,
  Stop,
} from 'react-native-svg';
import {
  COVER_ANIMATIONS,
  COVER_COLOURS,
  type CoverMotion,
} from '@tipme/contracts';
import { coverChoices } from '@/app/dashboard/studio/style-tab-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import {
  automaticLabel,
  draftPreview,
  takesColours,
  type CoverDraft,
} from '@/lib/cover-choice';
import {
  HEART_COVERS,
  PICTURES_FIRST,
  PICTURE_COVERS,
  coverKey,
  movingHint,
  movingLocked,
} from '@/lib/redesign-studio';
import { CoverPicture } from '~/settings/cover-picture';
import { Chips } from '~/ui/parts';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Colours, Head, Hint, Sub, Swatch, Tile, Tiles } from './bits';
import { CoverPhoto } from './cover-photo';
import type { CoverPick } from './use-cover-pick';

const MOTIONS: readonly { id: CoverMotion; label: string }[] = [
  { id: 'loop', label: 'Slow loop' },
  { id: 'once', label: 'Plays once' },
];

/** Cover: your own photo first, then Gradient or Plain, then TipMe's covers. */
export function Cover({
  editor,
  pick,
  asked,
  onAsked,
}: {
  editor: StudioEditorModel;
  pick: CoverPick;
  asked: boolean;
  onAsked: () => void;
}) {
  const { draft, plan, profile } = editor;
  const { chosen, key } = pick;
  const pro = plan === 'pro';
  const [all, setAll] = useState(
    () =>
      PICTURE_COVERS.findIndex((d) => d.id === chosen.design) >= PICTURES_FIRST,
  );
  const hint = movingHint(
    key.startsWith('moving:') ? chosen.animation : null,
    plan,
  );
  const motion: CoverMotion = chosen.motion ?? 'once';

  const moving = (id: string): CoverDraft => ({
    design: null,
    colour: chosen.colour,
    animation: id,
    motion: pro ? motion : 'once',
    animationColour: pro ? (chosen.animationColour ?? null) : null,
  });
  /** One of TipMe's covers as a tile, drawn as the page would show it. */
  const tile = (name: string, look: CoverDraft, locked = false) => {
    const own = coverKey('yours', look, false);
    return (
      <Tile
        key={own}
        name={name}
        on={key === own}
        locked={locked}
        onPress={() => (locked ? say(movingLocked(name)) : pick.choose(look))}
      >
        <CoverPicture
          cover={draftPreview(look, profile.handle, profile.plan)}
          style={StyleSheet.absoluteFill}
        />
      </Tile>
    );
  };
  const design = (d: { id: string; name: string }) =>
    tile(d.name, { design: d.id, colour: chosen.colour });

  return (
    <>
      <Head>Cover</Head>
      <Hint>
        The wide picture at the top of your page. Your own photo works best.
      </Hint>
      <CoverPhoto editor={editor} pick={pick} asked={asked} onAsked={onAsked} />

      <Sub>Simple</Sub>
      <Tiles label="Simple">
        {coverChoices(draft.style)
          .filter((c) => c.value !== 'yours')
          .map((c) => (
            <Tile
              key={c.value}
              name={c.label}
              on={key === c.value}
              onPress={() => pick.setType(c.value)}
            >
              <Simple plain={c.value === 'plain'} colour={editor.accentHex} />
            </Tile>
          ))}
      </Tiles>

      <Sub>From TipMe</Sub>
      <Sub small>Moving</Sub>
      <Tiles label="Moving">
        {COVER_ANIMATIONS.map((a) => tile(a.name, moving(a.id), a.pro && !pro))}
      </Tiles>
      {hint && <Hint>{hint}</Hint>}
      {pro && key.startsWith('moving:') && (
        <Box title="How it plays">
          <Chips
            label="How it plays"
            on="sheet"
            fill
            value={motion}
            options={MOTIONS}
            onChange={(next) => pick.choose({ ...chosen, motion: next })}
          />
          <BoxTitle>Colour</BoxTitle>
          <CoverColours
            value={chosen.animationColour ?? null}
            own
            onChange={(colour) =>
              pick.choose({ ...chosen, animationColour: colour })
            }
          />
        </Box>
      )}

      <Sub small>Pictures</Sub>
      <Tiles label="Pictures">
        {(all ? PICTURE_COVERS : PICTURE_COVERS.slice(0, PICTURES_FIRST)).map(
          design,
        )}
      </Tiles>
      {!all && (
        <Button
          label={`Show all ${PICTURE_COVERS.length}`}
          kind="quiet"
          small
          style={styles.more}
          onPress={() => setAll(true)}
        />
      )}

      <Sub small>Hearts</Sub>
      <Tiles label="Hearts">
        {[
          tile('TipMe picks', { design: null, colour: chosen.colour }),
          ...HEART_COVERS.map(design),
        ]}
      </Tiles>
      {key === 'auto' && <Hint>Now: {automaticLabel(profile.handle)}</Hint>}
      {key.startsWith('design:') && takesColours(chosen.design) && (
        <Box title="Colour">
          <CoverColours
            value={chosen.colour}
            onChange={(colour) =>
              pick.choose({ ...chosen, colour: colour ?? chosen.colour })
            }
          />
        </Box>
      )}
    </>
  );
}

function BoxTitle({ children }: { children: string }) {
  const t = useTheme();
  return (
    <Txt kind="strong" color={t.sheetInk} style={styles.boxTitle}>
      {children}
    </Txt>
  );
}
const Box = ({ title, children }: { title: string; children: ReactNode }) => (
  <View style={styles.box}>
    <BoxTitle>{title}</BoxTitle>
    {children}
  </View>
);

/** The two that need no picture: the page's own colour fading, or nothing at all. */
function Simple({ plain, colour }: { plain: boolean; colour: string }) {
  const id = useId();
  return (
    <Svg width="100%" height="100%" style={{ backgroundColor: '#ffffff' }}>
      <Defs>
        {plain ? (
          <Pattern
            id={id}
            width={16}
            height={16}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <Rect width={8} height={16} fill="#f1eff5" />
          </Pattern>
        ) : (
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={colour} />
            <Stop offset="1" stopColor={colour} stopOpacity={0.45} />
          </LinearGradient>
        )}
      </Defs>
      <Rect width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

const CoverColours = ({
  value,
  own = false,
  onChange,
}: {
  value: string | null;
  /** A moving cover's own colours can be kept. */
  own?: boolean;
  onChange: (colour: string | null) => void;
}) => (
  <Colours label="Colour">
    {own && (
      <Swatch
        name="Its own"
        words="Its own"
        on={value === null}
        onPress={() => onChange(null)}
      />
    )}
    {COVER_COLOURS.map((colour) => (
      <Swatch
        key={colour.id}
        name={colour.name}
        fill={colour.base}
        on={value === colour.id}
        onPress={() => onChange(colour.id)}
      />
    ))}
  </Colours>
);

const styles = StyleSheet.create({
  more: { marginTop: 12 },
  box: { marginTop: 14, gap: 4 },
  boxTitle: { marginTop: 6 },
});
