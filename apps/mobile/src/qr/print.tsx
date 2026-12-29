import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { PRO } from '@/lib/dashboard-nav';
import { cutWords, paperSize } from '@/lib/redesign-qr';
import { Card, Chips, Columns, Pair, Panel } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Stage } from './card';
import { NotFound } from './options';
import { usePrint } from './use-print';

const TITLE = 'Print your code';

/** Print: a shape, a preview, print. `start` and `size` are what My QR and Campaigns link with. */
export const PrintCode = ({ start, size }: { start: string; size: string }) => (
  <Whole key={`${start} ${size}`} start={start} size={size} />
);

function Whole({ start, size }: { start: string; size: string }) {
  const t = useTheme();
  const of = usePrint(start, size);
  const { model, wait, busy, shapes, shape, name, page, styleHref } = of;
  const { label, previewing } = model;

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
              onChange={of.setShape}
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
              onPress={() => void of.print()}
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
                    source={{ html: of.html(scale) }}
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
