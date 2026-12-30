import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { businessCodesQuery, type SheetShape } from '@/lib/redesign-business';
import { SIGN_INKS } from '@/lib/redesign-sign';
import { Chips, Choices, LoadFailed, Panel } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { Lead, Legend, PanelBones } from './parts';
import { SignPicture } from './sign-picture';
import { SHAPES, usePrintCodes } from './use-print-codes';

/**
 * Print your codes (business-codes.tsx on the website): one page for each place, or for each person. The
 * addresses it answers to are the website's: ?business=, and ?location=, ?member= or ?format= for fewer.
 */
export function PrintCodes() {
  const params = useLocalSearchParams<Record<string, string>>();
  const asked = businessCodesQuery({ get: (name) => params[name] ?? null });
  return <Codes key={JSON.stringify(asked)} asked={asked} />;
}

function Codes({ asked }: { asked: ReturnType<typeof businessCodesQuery> }) {
  const {
    answer,
    read,
    shape,
    setShape,
    inkId,
    setInkId,
    logo,
    sheets,
    print,
    printing,
  } = usePrintCodes(asked);
  return (
    <Screen title="Print your codes" testID="business-codes">
      {!answer ? (
        <PanelBones label="Loading your codes" heights={[44, 260]} />
      ) : answer.state === 'not-verified' ? (
        <Lead
          title="Not ready to print yet"
          body="You can print once TipMe verifies your business."
        />
      ) : answer.state === 'failed' ? (
        <LoadFailed onRetry={read} />
      ) : (
        <>
          <Panel>
            <Legend>What to print</Legend>
            <Choices
              label="What to print"
              options={(Object.keys(SHAPES) as SheetShape[]).map((id) => ({
                id,
                label: `${SHAPES[id].name}, ${SHAPES[id].size}`,
              }))}
              value={shape}
              onChange={setShape}
            />
            <Legend>Colour</Legend>
            <Chips
              label="Colour"
              on="sheet"
              options={SIGN_INKS.map(({ id, name }) => ({ id, label: name }))}
              value={inkId}
              onChange={setInkId}
            />
            {sheets.length > 0 && (
              <Button
                full
                kind="purple"
                icon="print"
                label={`Print ${sheets.length} ${sheets.length === 1 ? 'page' : 'pages'}`}
                busy={printing}
                disabled={logo === undefined}
                onPress={() => void print()}
                style={{ marginTop: 18 }}
              />
            )}
          </Panel>
          {sheets.length === 0 ? (
            shape === 'badge' ? (
              <Lead
                title="Nobody has joined yet"
                body="Badges show here when staff accept."
              />
            ) : (
              <Lead
                title="You have no open place"
                body="Add one to print its code."
              />
            )
          ) : (
            sheets.map(({ key, label, sign }) => (
              <View key={key} style={styles.sheet}>
                <SignPicture sign={sign} logo={logo} label={label} />
              </View>
            ))
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  sheet: { borderRadius: 14, borderCurve: 'continuous', overflow: 'hidden' },
});
