import { StyleSheet, useWindowDimensions, View } from 'react-native';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { SIGN_INKS } from '@/lib/redesign-sign';
import { Chips, Choices, Panel } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Nothing } from './branches';
import { NoCodes, SignPicture } from './code-parts';
import { ListWait, SheetActs } from './parts';
import { printPlace } from './places';
import { pagesOf, usePrintSigns } from './use-print';

const SHAPES = [
  { id: 'sign', label: 'Sign', small: 'A5' },
  { id: 'tent', label: 'Table card', small: 'A6' },
] as const;

/** One page for each code, or the one asked for. */
export function PrintCodes({
  organisation,
  only,
}: {
  organisation: GivingOrganisationDetail;
  only?: string;
}) {
  if (organisation.status !== 'verified')
    return (
      <Screen title="Print your codes" testID="giving-print">
        <NoCodes organisation={organisation} />
      </Screen>
    );
  return <Print organisation={organisation} only={only} />;
}

function Print({
  organisation,
  only,
}: {
  organisation: GivingOrganisationDetail;
  only?: string;
}) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const signs = usePrintSigns(organisation);
  const { codes, logo, retry, shape, setShape, inkId, setInkId, ink } = signs;
  if (!codes)
    return (
      <Screen title="Print your codes" testID="giving-print">
        <ListWait
          failed={codes === null}
          label="Loading your codes"
          onRetry={retry}
        />
      </Screen>
    );
  const sheets = codes.filter((code) => !only || code.path === only);
  const { id, name } = organisation;
  const across = shape === 'sign' ? 2 : 3;
  // The page's own edges, then the gaps between the sheets.
  const each = Math.floor((width - 32 - 12 * (across - 1)) / across);
  return (
    <Screen title="Print your codes" testID="giving-print">
      <Panel>
        <Choices
          label="What to print"
          options={SHAPES}
          value={shape}
          onChange={setShape}
        />
        <Txt kind="small" weight={600} color={t.sheetInk} style={styles.colour}>
          Colour
        </Txt>
        <Chips
          label="Colour"
          on="sheet"
          fill
          options={SIGN_INKS.map((option) => ({
            id: option.id,
            label: option.name,
          }))}
          value={inkId}
          onChange={setInkId}
        />
        <SheetActs>
          {sheets.length > 0 && (
            <Button
              label={pagesOf(sheets.length)}
              icon="print"
              kind="purple"
              full
              busy={signs.busy}
              disabled={logo === undefined}
              onPress={() => void signs.print(sheets)}
            />
          )}
          {codes.length > sheets.length && (
            <Button
              label={`Print all ${codes.length} instead`}
              kind="quiet"
              full
              href={printPlace(id)}
            />
          )}
        </SheetActs>
      </Panel>
      {sheets.length === 0 ? (
        <Nothing
          title={codes.length > 0 ? 'That code isn’t used now' : 'No codes now'}
        >
          {codes.length > 0
            ? 'Its purpose or branch was hidden, removed or closed.'
            : 'Your branch isn’t open to people who give.'}
        </Nothing>
      ) : (
        <View style={styles.sheets}>
          {logo !== undefined &&
            sheets.map((code) => (
              <View key={code.path} style={styles.sheet}>
                <SignPicture
                  code={code}
                  organisation={name}
                  logo={logo}
                  ink={ink}
                  width={each}
                />
              </View>
            ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  colour: { marginTop: 16, marginBottom: 8 },
  sheets: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  sheet: { overflow: 'hidden', borderRadius: 8 },
});
