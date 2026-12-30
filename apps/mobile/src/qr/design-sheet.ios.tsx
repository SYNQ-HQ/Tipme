import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { PRO } from '@/lib/dashboard-nav';
import { CARD_COLOURS, CODE_COLOURS, type CardColour } from '@/lib/qr-look';
import { paperCard } from '@/lib/qr-paper';
import type { QrModel } from '~/swaps/app/dashboard/qr/use-qr';
import { Inspector } from '~/pad/inspector';
import { usePad } from '~/pad/room';
import { ListRow, ListSwitch, Section } from '~/ui/list';
import { Chips, Slip } from '~/ui/parts';
import { buzz, Press, TextButton } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { Styles } from './design-tiles';

const TABS = [
  { id: 'designs', label: 'Designs' },
  { id: 'colours', label: 'Colours' },
] as const;

/**
 * Choosing how the code looks, with the code itself in sight above. What is touched is only tried on: the
 * tick keeps all of it, and the cross puts everything back.
 */
export function DesignSheet({
  model,
  cardColour,
  open,
  onClose,
}: {
  model: QrModel;
  /** The colour the card has now, picked or not. */
  cardColour: CardColour;
  open: boolean;
  onClose: () => void;
}) {
  const { trying, design, codeColour } = model;
  const [tab, setTab] = useState<'designs' | 'colours'>('designs');
  const leave = () => {
    trying.drop();
    onClose();
  };
  const Holder = usePad() ? Inspector : Sheet;
  return (
    <Holder
      half
      open={open}
      title="Design"
      busy={trying.keeping}
      onClose={leave}
      way={
        trying.needsPro
          ? { label: 'Get Pro', href: PRO, onPress: leave }
          : undefined
      }
      done={{
        label: 'Done',
        onPress: () => void trying.keep().then((kept) => kept && onClose()),
      }}
    >
      <Chips fill label="Design" options={TABS} value={tab} onChange={setTab} />
      {tab === 'designs' ? (
        <>
          <Styles
            model={model}
            card={paperCard(cardColour)}
            onPick={(style, card) =>
              trying.on(card ? { style, cardColour: card } : { style })
            }
          />
          {model.designsFailed && (
            <View style={styles.failed}>
              <Slip>
                The Pro designs couldn’t be loaded, so only the free styles are
                listed.
              </Slip>
              <TextButton label="Try again" onPress={model.reloadDesigns} />
            </View>
          )}
        </>
      ) : (
        <View style={styles.colours}>
          <Section
            foot={
              design?.kind === 'photo'
                ? 'The photo mosaic keeps your photo’s own colours.'
                : undefined
            }
          >
            {design?.kind !== 'photo' && (
              <Dots
                name="Code"
                options={CODE_COLOURS.map((c) => ({
                  id: c.id,
                  label: c.label,
                  dot: [c.body, c.eye] as const,
                }))}
                // A design keeps its own colours until one is picked; a free style starts as classic.
                chosen={codeColour ?? (design ? null : 'classic')}
                onChoose={(colour) => trying.on({ codeColour: colour })}
              />
            )}
            <Dots
              name="Card"
              options={CARD_COLOURS.map((c) => ({
                id: c.id,
                label: c.label,
                dot: [c.card, c.card] as const,
              }))}
              chosen={cardColour}
              onChoose={(colour) => trying.on({ cardColour: colour })}
            />
            <ListSwitch
              label="Show “Scan to tip” and my username"
              value={model.lettered}
              onChange={(lettered) => trying.on({ lettered })}
            />
          </Section>
          {design && codeColour && design.kind !== 'photo' && (
            <TextButton
              label="Use the design’s own colours"
              onPress={() => trying.on({ codeColour: null })}
            />
          )}
        </View>
      )}
    </Holder>
  );
}

function Dots<Id extends string>({
  name,
  options,
  chosen,
  onChoose,
}: {
  name: string;
  options: readonly {
    id: Id;
    label: string;
    dot: readonly [left: string, right: string];
  }[];
  chosen: Id | null;
  onChoose: (id: Id) => void;
}) {
  const t = useTheme();
  return (
    <ListRow
      title={name}
      end={
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel={name}
          style={styles.dots}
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
                style={styles.touch}
              >
                <View
                  style={[
                    styles.ring,
                    { borderColor: on ? t.link : 'transparent' },
                  ]}
                >
                  <Svg width={32} height={32} viewBox="0 0 32 32">
                    <Path d="M16 0a16 16 0 0 0 0 32z" fill={dot[0]} />
                    <Path d="M16 0a16 16 0 0 1 0 32z" fill={dot[1]} />
                    <Circle
                      cx={16}
                      cy={16}
                      r={15.5}
                      fill="none"
                      stroke={t.tileOn}
                    />
                  </Svg>
                </View>
              </Press>
            );
          })}
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  failed: { gap: 6, marginTop: 14 },
  colours: { gap: 6, marginTop: 14 },
  dots: { flexDirection: 'row', marginRight: -7, marginVertical: -4 },
  touch: {
    width: 50,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: { padding: 2, borderWidth: 2.5, borderRadius: 21 },
});
