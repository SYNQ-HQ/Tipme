import * as Printer from 'expo-print';
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { QR_FORMATS, QR_TENT_FORMAT } from '@/app/dashboard/qr/formats/formats';
import { useQr } from '@/app/dashboard/qr/use-qr';
import { PRO } from '@/lib/dashboard-nav';
import { cutWords, FREE_SHAPES, paperSize } from '@/lib/redesign-qr';
import { Card, Chips, Columns, Pair, Panel } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Stage, useCodeWait } from './card';
import { NotFound } from './options';
import { measuresOf, sheetHtml, type Shape, type SheetInput } from './sheet';

const TITLE = 'Print your code';
/** A page's own pixels in a millimetre: iOS draws the page in points, Android in CSS pixels. */
const PER_MM = (Platform.OS === 'ios' ? 72 : 96) / 25.4;
const points = (mm: number) => Math.round((mm * 72) / 25.4);

/** Print: a shape, a preview, print. `start` and `size` are what My QR and Campaigns link with. */
export const PrintCode = ({ start, size }: { start: string; size: string }) => (
  <Whole key={`${start} ${size}`} start={start} size={size} />
);

function Whole({ start, size }: { start: string; size: string }) {
  const t = useTheme();
  // Print is sharper than the screen's 1024.
  const model = useQr({ start, artSize: 1400 });
  const { profile, design, art, paper, label, target, previewing } = model;
  const wait = useCodeWait(model);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shapes: readonly { id: Shape; name: string }[] = design
    ? [...QR_FORMATS, QR_TENT_FORMAT]
    : FREE_SHAPES;
  const asked = picked ?? size;
  const shape = (shapes.find((one) => one.id === asked) ?? shapes[0]!).id;
  const name = shapes.find((one) => one.id === shape)!.name;
  const styleHref = `/dashboard/qr${target ? `?c=${target}` : ''}`;

  if (previewing && !wait)
    return (
      <Screen title={TITLE}>
        <Card>
          <Txt kind="lead" color={t.cardInk}>
            This design needs Pro
          </Txt>
          <Txt color={t.cardQuiet} style={styles.quiet}>
            Your page is on Free now, so this design is only a preview and its
            code doesn’t open your page. Pick a free style to print.
          </Txt>
          <View style={styles.acts}>
            <Button
              small
              kind="white"
              label="Pick a free style"
              href={styleHref}
            />
            <Button small kind="card" label="See Pro" href={PRO} />
          </View>
        </Card>
      </Screen>
    );

  const { page } = measuresOf(shape);
  const sheet: SheetInput = {
    shape,
    code: design ? { picture: art.url ?? '' } : { svg: paper.svg },
    // Paper is white until a card colour is picked, in the dark look too.
    card: paper.card,
    handle: profile.handle,
    name: profile.displayName,
    role: profile.role ?? null,
    label,
    lettered: model.lettered,
  };
  const print = async () => {
    if (busy || wait) return;
    setBusy(true);
    try {
      await Printer.printAsync({
        html: sheetHtml(sheet, PER_MM),
        width: points(page[0]),
        height: points(page[1]),
      });
    } catch (error) {
      // iOS says this when the person closes the printer without printing.
      if ((error as { code?: string }).code !== 'ERR_PRINT_INCOMPLETE')
        say('We couldn’t open the printer. Please try again.');
    }
    setBusy(false);
  };
  return (
    <Screen title={TITLE}>
      <Columns>
        <Panel title="What are you printing?">
          <View style={styles.shapes}>
            <Chips
              on="sheet"
              label="Shape"
              bleed={24}
              options={shapes.map((one) => ({ id: one.id, label: one.name }))}
              value={shape}
              onChange={setPicked}
            />
          </View>
          <Pair first label="Prints on">
            {paperSize(shape)}
          </Pair>
          <Pair label="Opens">{label}</Pair>
          <Txt kind="small" color={t.sheetQuiet} style={styles.cut}>
            {cutWords(shape)}
          </Txt>
          {model.notFound && <NotFound />}
          <View style={styles.buttons}>
            <Button
              full
              kind="purple"
              icon="print"
              label="Print"
              busy={busy}
              disabled={wait !== null}
              onPress={() => void print()}
            />
            <Button
              full
              kind="quiet"
              label="Change the style"
              href={styleHref}
            />
          </View>
        </Panel>
        <Panel>
          <Stage wait={wait}>
            {(side) => {
              const scale = Math.min(side / page[0], (side * 1.25) / page[1]);
              return (
                <View
                  accessible
                  accessibilityRole="image"
                  accessibilityLabel={`Preview. ${name} for ${label}`}
                  pointerEvents="none"
                  style={{ width: page[0] * scale, height: page[1] * scale }}
                >
                  <WebView
                    source={{ html: sheetHtml(sheet, scale) }}
                    originWhitelist={['*']}
                    javaScriptEnabled={false}
                    scrollEnabled={false}
                    // Android would enlarge the words with the phone's own text size.
                    textZoom={100}
                    style={styles.clear}
                  />
                </View>
              );
            }}
          </Stage>
        </Panel>
      </Columns>
    </Screen>
  );
}

const styles = StyleSheet.create({
  quiet: { marginTop: 4 },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  shapes: { marginTop: 10, marginBottom: 6 },
  cut: { marginTop: 6 },
  buttons: { gap: 10, marginTop: 16 },
  clear: { flex: 1, backgroundColor: 'transparent' },
});
