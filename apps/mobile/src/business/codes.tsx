import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import * as Print from 'expo-print';
import { track } from '@/lib/analytics';
import { codeUrl, printedLink } from '@/lib/business-sign';
import { loadBusinessCodes, type CodesAnswer } from '@/lib/business/codes-api';
import { businessCodesQuery, type SheetShape } from '@/lib/redesign-business';
import { SIGN_INKS } from '@/lib/redesign-sign';
import { WEB_ORIGIN } from '~/native/config';
import { Chips, Choices, LoadFailed, Panel } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { useRead } from './again';
import { Lead, Legend, PanelBones } from './parts';
import { placeSign, signPages, signSvg, staffBadge, type Sign } from './sign';
import { SignPicture, useSignLogo, WEB_HOST } from './sign-picture';

const SHAPES: Record<
  SheetShape,
  { name: string; size: string; mm: { width: number; height: number } }
> = {
  sign: { name: 'Wall sign', size: 'A5', mm: { width: 148, height: 210 } },
  tent: { name: 'Table card', size: 'A6', mm: { width: 105, height: 148 } },
  badge: {
    name: 'Staff badge',
    size: '85 × 55 mm',
    mm: { width: 85, height: 55 },
  },
};
const POINTS_IN_MM = 72 / 25.4;

type Sheet = { key: string; label: string; sign: Sign };

/**
 * Print your codes (business-codes.tsx on the website): one page for each place, or for each person. The
 * addresses it answers to are the website's: ?business=, and ?location=, ?member= or ?format= for fewer.
 */
export function PrintCodes() {
  const params = useLocalSearchParams<Record<string, string>>();
  const asked = businessCodesQuery({ get: (name) => params[name] ?? null });
  return <Codes key={JSON.stringify(asked)} {...asked} />;
}

function Codes({
  businessId,
  onlyPlace,
  onlyMember,
  start,
}: ReturnType<typeof businessCodesQuery>) {
  const { answer, read } = useRead<CodesAnswer>(() =>
    businessId
      ? loadBusinessCodes(businessId)
      : Promise.resolve({ state: 'failed' }),
  );
  const [shape, setShape] = useState<SheetShape>(start);
  const [inkId, setInkId] = useState<string>(SIGN_INKS[0].id);
  const [printing, setPrinting] = useState(false);
  const codes = answer?.state === 'ready' ? answer.codes : null;
  const logo = useSignLogo(codes?.business.logoPath);
  const sheets = useMemo((): Sheet[] => {
    if (!codes) return [];
    const { business, location: places, staff } = codes;
    const ink = SIGN_INKS.find((one) => one.id === inkId) ?? SIGN_INKS[0];
    if (shape === 'badge')
      return staff
        .filter(
          (person) =>
            (!onlyMember || person.memberId === onlyMember) &&
            (!onlyPlace || person.locationId === onlyPlace),
        )
        .map((person) => {
          const url = codeUrl(WEB_ORIGIN, person.path);
          const name = person.shownName;
          const place =
            places.find((one) => one.locationId === person.locationId)?.name ??
            '';
          return {
            key: person.memberId,
            label: `Badge for ${name} at ${business.name}, ${place}: QR code for ${printedLink(url)}`,
            sign: staffBadge({
              url,
              name,
              business: business.name,
              host: WEB_HOST,
              ink,
            }),
          };
        });
    return places
      .filter((place) => !onlyPlace || place.locationId === onlyPlace)
      .map((place) => {
        const url = codeUrl(WEB_ORIGIN, place.path);
        return {
          key: place.locationId,
          label: `Sign for ${business.name}, ${place.name}: QR code for ${printedLink(url)}`,
          sign: placeSign({
            url,
            business: business.name,
            place: place.name,
            link: printedLink(url),
            logo: Boolean(logo),
            ink,
          }),
        };
      });
  }, [codes, shape, inkId, logo, onlyMember, onlyPlace]);

  const print = async () => {
    if (printing || logo === undefined) return;
    setPrinting(true);
    track('qr_printed', { surface: 'qr' });
    const { mm } = SHAPES[shape];
    try {
      await Print.printAsync({
        html: signPages(
          sheets.map(({ sign }) => signSvg(sign, logo)),
          mm,
        ),
        width: Math.round(mm.width * POINTS_IN_MM),
        height: Math.round(mm.height * POINTS_IN_MM),
        margins: { top: 0, right: 0, bottom: 0, left: 0 },
      });
    } catch (error) {
      // iOS answers a closed print window as a failure too; that needs no words.
      if ((error as { code?: string }).code !== 'ERR_PRINT_INCOMPLETE')
        say('We couldn’t print that. Please try again.');
    }
    setPrinting(false);
  };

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
