import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { CARD_COLOURS, CODE_COLOURS, type CardColour } from '@/lib/qr-look';
import type { QrModel } from '~/swaps/app/dashboard/qr/use-qr';
import { Icon } from '~/ui/icon';
import { Choices, Panel, Slip, SwitchRow } from '~/ui/parts';
import { buzz, Press, TextButton } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { RADIUS, TAP, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Part, Styles } from './tiles';

/** Choosing: which link, which design, and its colours. Everything saves as it is tapped. */
export function QrOptions({
  model,
  cardColour,
  dark,
}: {
  model: QrModel;
  /** The colour the card has now, picked or not. */
  cardColour: CardColour;
  /** The dark look with no colour picked: say why the card is black. */
  dark: boolean;
}) {
  const { design, previewing, codeColour } = model;
  const pro = design !== null;
  const t = useTheme();
  return (
    <Panel>
      <WhichLink model={model} />
      <Hint>
        {model.target
          ? 'Tips from this code count under this campaign.'
          : 'Use a campaign to see which place brings in tips.'}
      </Hint>
      {model.notFound && <NotFound />}
      {model.designsFailed && (
        <Slip>
          The Pro designs couldn’t be loaded, so only the free styles are
          listed.
        </Slip>
      )}
      {model.designsFailed && (
        <TextButton
          label="Try again"
          color={t.sheetLink}
          onPress={model.reloadDesigns}
        />
      )}
      <Styles model={model} />
      {design?.kind === 'photo' ? (
        <Hint>The photo mosaic keeps your photo’s own colours.</Hint>
      ) : (
        !previewing && (
          <Colours
            name="Code colour"
            options={CODE_COLOURS.map((c) => ({
              id: c.id,
              label: c.label,
              dot: [c.body, c.eye] as const,
            }))}
            // A design keeps its own colours until one is picked; a free style starts as classic.
            chosen={codeColour ?? (pro ? null : 'classic')}
            onChoose={(colour) => void model.chooseCodeColour(colour)}
          >
            {pro && codeColour && (
              <TextButton
                label="Use the design’s own colours"
                color={t.sheetLink}
                onPress={() => void model.chooseCodeColour(null)}
              />
            )}
          </Colours>
        )
      )}
      {!previewing && (
        <>
          <Colours
            name="Card colour"
            options={CARD_COLOURS.map((c) => ({
              id: c.id,
              label: c.label.replace(/ card$/, ''),
              dot: [c.card, c.card] as const,
            }))}
            chosen={cardColour}
            onChoose={(colour) => void model.chooseCardColour(colour)}
          >
            {dark && (
              <Hint>
                Black to match your dark dashboard, until you pick one. Paper
                stays white.
              </Hint>
            )}
          </Colours>
          <View style={styles.letters}>
            <SwitchRow
              on="sheet"
              first
              label="Show “Scan to tip” and my username"
              value={model.lettered}
              onChange={(on) => void model.setLettering(on)}
            />
          </View>
        </>
      )}
    </Panel>
  );
}

export const NotFound = () => (
  <Slip>We couldn’t find that campaign, so this code opens your page.</Slip>
);

const Hint = ({ children }: { children: ReactNode }) => {
  const t = useTheme();
  return (
    <Txt kind="small" color={t.sheetQuiet} style={styles.hint}>
      {children}
    </Txt>
  );
};

function WhichLink({ model }: { model: QrModel }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const { target, targets, finding } = model;
  const name = targets.find((one) => one.id === target)?.name ?? '';
  return (
    <>
      <Txt kind="small" weight={600} color={t.sheetInk}>
        Which link?
      </Txt>
      <Press
        give={0.99}
        disabled={finding}
        accessibilityLabel={`Which link? ${name}`}
        accessibilityState={{ expanded: open, disabled: finding }}
        onPress={() => setOpen(true)}
        style={[
          styles.select,
          { backgroundColor: t.sheetTile },
          finding ? { opacity: 0.6 } : null,
        ]}
      >
        <Txt weight={600} color={t.sheetInk} style={styles.grow}>
          {name}
        </Txt>
        <View style={styles.turned}>
          <Icon name="chev" color={t.sheetInk} size={18} />
        </View>
      </Press>
      <Sheet open={open} onClose={() => setOpen(false)} title="Which link?">
        <Choices
          label="Which link?"
          value={target}
          options={targets.map((one) => ({ id: one.id, label: one.name }))}
          onChange={(id) => {
            model.setTarget(id);
            setOpen(false);
          }}
        />
      </Sheet>
    </>
  );
}

function Colours<Id extends string>({
  name,
  options,
  chosen,
  onChoose,
  children,
}: {
  name: string;
  options: readonly {
    id: Id;
    label: string;
    dot: readonly [left: string, right: string];
  }[];
  chosen: Id | null;
  onChoose: (id: Id) => void;
  children?: ReactNode;
}) {
  const t = useTheme();
  return (
    <View style={styles.part}>
      <Part>{name}</Part>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={name}
        style={styles.colours}
      >
        {options.map(({ id, label, dot }) => {
          const on = chosen === id;
          return (
            <Press
              key={id}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={label}
              onPress={() => {
                if (!on) buzz.step();
                onChoose(id);
              }}
              style={[
                styles.colour,
                { backgroundColor: on ? t.sheetInk : t.sheetTile },
              ]}
            >
              <View style={styles.dot}>
                <View style={[styles.half, { backgroundColor: dot[0] }]} />
                <View style={[styles.half, { backgroundColor: dot[1] }]} />
              </View>
              <Txt
                kind="small"
                weight={700}
                color={on ? t.sheet : t.sheetInk}
                style={styles.shrink}
              >
                {label}
              </Txt>
            </Press>
          );
        })}
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  shrink: { flexShrink: 1 },
  hint: { marginTop: 6 },
  select: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 54,
    marginTop: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: RADIUS.field,
  },
  turned: { transform: [{ rotate: '90deg' }] },
  part: { marginTop: 22 },
  colours: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  colour: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: TAP,
    paddingHorizontal: 16,
    paddingVertical: 4,
    borderRadius: RADIUS.full,
  },
  dot: {
    flexDirection: 'row',
    width: 20,
    height: 20,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#8888889c',
  },
  half: { flex: 1 },
  letters: { marginTop: 14 },
});
