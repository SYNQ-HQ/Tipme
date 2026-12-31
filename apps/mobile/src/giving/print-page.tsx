import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { codesTitle } from '@/lib/redesign-giving-lists';
import { SIGN_INKS } from '@/lib/redesign-sign';
import { Section, ValueRow } from '~/ui/list';
import { Alone, Bone, Chips, LoadFailed } from '~/ui/parts';
import { Button } from '~/ui/press';
import { PullRow } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { STAGE_SPACE, stageGround } from '~/ui/stage-look';
import { BRAND, RADIUS, useTheme } from '~/ui/theme';
import { Dot, DotsRow } from '~/ui/tiles';
import { SignPicture } from './code-parts';
import { NoCodes, NoneNow } from './no-codes';
import { inGiving, type InGiving } from './place';
import { SIGN } from './sign';
import { pagesOf, usePrintSigns } from './use-print';

const TITLE = 'Print codes';
const SHAPES = [
  { id: 'sign', label: 'Sign' },
  { id: 'tent', label: 'Table card' },
] as const;
const SIZE = { sign: 'A5', tent: 'A6' } as const;
/** How tall the sheet may stand, so the choices under it are in sight. */
const TALL = 250;
const WIDE = (TALL * SIGN.width) / SIGN.height;

/** The codes on paper, as they come out: a page for each, or for the one `?code=` names. */
export const GivingPrint = inGiving(TITLE, Drawn, { part: 'codes', rows: 3 });

function Drawn({ organisation }: InGiving) {
  if (organisation.status !== 'verified')
    return (
      <Screen title={TITLE} small middle testID="giving-print">
        <NoCodes organisation={organisation} />
      </Screen>
    );
  return <Print organisation={organisation} />;
}

function Print({ organisation }: { organisation: GivingOrganisationDetail }) {
  const t = useTheme();
  const { code: asked } = useLocalSearchParams<{ code?: string }>();
  const [only, setOnly] = useState(asked ?? null);
  const signs = usePrintSigns(organisation);
  const { codes, logo, shape, ink } = signs;
  if (codes === null)
    return (
      <Screen title={TITLE} small testID="giving-print">
        <LoadFailed
          title="Your codes didn’t load"
          body="Check your connection and try again."
          onRetry={async () => signs.retry()}
        />
      </Screen>
    );
  if (codes?.length === 0)
    return (
      <Screen title={TITLE} small middle testID="giving-print">
        <NoneNow />
      </Screen>
    );
  const sheets = (codes ?? []).filter((code) => !only || code.path === only);
  const first = sheets[0];
  const all = `All ${codes?.length ?? 0}`;
  return (
    <Screen title={TITLE} small testID="giving-print">
      <View
        testID="stage"
        style={[styles.room, { backgroundColor: stageGround(t) }]}
      >
        {codes && !first ? (
          <Alone
            icon="qr"
            title="That code isn’t used now"
            body="Its purpose or branch was hidden, removed or closed."
          />
        ) : first && logo !== undefined ? (
          <View style={styles.sheet}>
            <SignPicture
              code={first}
              organisation={organisation.name}
              logo={logo}
              ink={ink}
              width={WIDE}
            />
          </View>
        ) : (
          <Bone width={WIDE} height={TALL} />
        )}
      </View>
      <Chips
        label="What to print"
        fill
        options={SHAPES}
        value={shape}
        onChange={signs.setShape}
      />
      <Section>
        <ValueRow label="Size">{SIZE[shape]}</ValueRow>
        <DotsRow name="Colour">
          {SIGN_INKS.map((one) => (
            <Dot
              key={one.id}
              name={one.name}
              // What gives the sheet its colour: its ink on white, or the paper itself.
              fill={one.id === 'black' ? one.ink : one.paper}
              ink={BRAND.white}
              picked={signs.inkId === one.id}
              onPress={() => signs.setInkId(one.id)}
            />
          ))}
        </DotsRow>
        {codes ? (
          <PullRow
            title="Which"
            options={[
              { label: all, on: !only, onPress: () => setOnly(null) },
              ...codes.map((code) => ({
                label: codesTitle(code),
                on: code.path === only,
                onPress: () => setOnly(code.path),
              })),
            ]}
          />
        ) : (
          <ValueRow label="Which">{''}</ValueRow>
        )}
      </Section>
      <Button
        full
        kind="purple"
        label={sheets.length > 0 ? pagesOf(sheets.length) : 'Print'}
        busy={signs.busy}
        // The logo belongs on it: wait for that to load.
        disabled={!first || logo === undefined}
        onPress={() => void signs.print(sheets)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  room: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: TALL + 40,
    marginBottom: STAGE_SPACE.giving,
    paddingVertical: 20,
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  sheet: { boxShadow: '0 4px 18px #0000002e' },
});
