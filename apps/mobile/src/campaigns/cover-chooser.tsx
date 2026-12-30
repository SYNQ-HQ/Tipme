import { StyleSheet, View } from 'react-native';
import {
  COVER_ANIMATIONS,
  COVER_COLOURS,
  COVER_DESIGNS,
  type CoverDesignChoice,
} from '@tipme/contracts';
import { asSaved } from '@/app/dashboard/campaigns/[id]/use-campaign-page';
import {
  choiceBody,
  draftFromChoice,
  draftPreview,
  takesColours,
  type CoverDraft,
} from '@/lib/cover-choice';
import { CoverPicture } from '~/settings/cover-picture';
import { Pick } from '~/settings/parts';
import { buzz, Press } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** Covers for a campaign: "Same as page", the animated covers, then the designs. All Pro's. */
export function CoverChooser({
  value,
  onChange,
  handle,
  disabled,
}: {
  value: CoverDesignChoice | null;
  onChange: (next: CoverDesignChoice | null) => void;
  handle: string;
  disabled: boolean;
}) {
  const t = useTheme();
  const draft: CoverDraft = value
    ? draftFromChoice(asSaved(value))
    : { design: null, colour: 'neutral' };
  const pick = (next: CoverDraft) => {
    if (!disabled) onChange(choiceBody(next, true));
  };
  const tile = (id: string, name: string, on: boolean, next?: CoverDraft) => (
    <View key={id} style={styles.tile}>
      <Press
        accessibilityRole="radio"
        accessibilityLabel={name}
        accessibilityState={{ checked: on, disabled }}
        disabled={disabled}
        onPress={() => {
          if (!on) buzz.step();
          if (next) pick(next);
          else onChange(null);
        }}
        style={[
          styles.choice,
          {
            backgroundColor: t.sheetTile,
            borderColor: on ? t.sheetInk : 'transparent',
          },
        ]}
      >
        {next && (
          <CoverPicture
            cover={draftPreview(next, handle, 'pro')}
            style={styles.thumb}
          />
        )}
        <Txt kind="tiny" weight={700} color={t.sheetInk} style={styles.name}>
          {name}
        </Txt>
      </Press>
    </View>
  );
  return (
    <View>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel="Cover"
        style={styles.tiles}
      >
        {tile('page', 'Same as page', value === null)}
        {COVER_ANIMATIONS.map((option) =>
          tile(option.id, option.name, value?.animation === option.id, {
            design: null,
            colour: draft.colour,
            animation: option.id,
            motion: draft.motion ?? 'once',
            animationColour: null,
          }),
        )}
        {COVER_DESIGNS.map((design) =>
          tile(
            design.id,
            design.name,
            !value?.animation && value?.design === design.id,
            { design: design.id, colour: draft.colour },
          ),
        )}
      </View>
      {draft.animation && (
        <Pick
          label="How it plays"
          value={draft.motion ?? 'once'}
          onChange={(motion) => pick({ ...draft, motion })}
          options={[
            { id: 'once', name: 'Plays once', label: 'Plays once' },
            { id: 'loop', name: 'Slow loop', label: 'Slow loop' },
          ]}
        />
      )}
      {!draft.animation && takesColours(draft.design) && (
        <Pick
          label="Colour"
          value={draft.colour}
          onChange={(colour) => pick({ ...draft, colour })}
          options={COVER_COLOURS.map((colour) => ({
            id: colour.id,
            name: colour.name,
            label: colour.name,
            dot: colour.base,
          }))}
        />
      )}
      <Txt kind="tiny" color={t.sheetQuiet} style={styles.hint}>
        Optional. From the same covers as your page. “Same as page” uses yours.
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  tile: { flexGrow: 1, flexBasis: '45%', minWidth: 120 },
  choice: {
    minHeight: 48,
    justifyContent: 'center',
    borderRadius: 14,
    borderWidth: 2.5,
    overflow: 'hidden',
  },
  thumb: { height: 60 },
  name: { paddingHorizontal: 10, paddingVertical: 8 },
  hint: { marginTop: 12 },
});
