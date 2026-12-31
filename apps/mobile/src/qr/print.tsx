import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { PRO } from '@/lib/dashboard-nav';
import { cutWords, paperSize } from '@/lib/redesign-qr';
import { Columns } from '~/pad/columns';
import { useColumns } from '~/pad/room';
import { ListRow, Section, ValueRow } from '~/ui/list';
import { Alone, Chips, Slip } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { PAPER, STAGE_SPACE, stageGround } from '~/ui/stage-look';
import { RADIUS, useTheme } from '~/ui/theme';
import { Stage } from './card';
import { usePrint } from './use-print';
import { useShopFile } from './use-shop-file';

/** Print: the sheet as it comes out, which shape, and the phone's own printer. */
export const PrintCode = ({ start, size }: { start: string; size: string }) => (
  <Whole key={`${start} ${size}`} start={start} size={size} />
);

function Whole({ start, size }: { start: string; size: string }) {
  const t = useTheme();
  const of = usePrint(start, size);
  const { model, wait, shape, shapes, page, styleHref } = of;
  const { label, design, target } = model;
  const shop = useShopFile(model);
  const tall = useColumns() ? TALLER : TALL;
  if (model.previewing && !wait)
    return (
      <Screen title="Print" small middle>
        <Alone
          icon="lock"
          title={`${design?.name ?? 'This'} is a Pro design`}
          body="Its code is only a preview and doesn’t open your page. Pick a free design to print."
        >
          <Button kind="purple" label="Pick a design" href={styleHref} />
          <Button kind="quiet" label="Get Pro" href={PRO} />
        </Alone>
      </Screen>
    );
  return (
    <Screen title="Print" small columns testID="print">
      <Columns
        aside={
          <>
            <Chips
              label="What to print"
              fill={shapes.length <= 3}
              options={shapes.map((one) => ({ id: one.id, label: one.name }))}
              value={shape}
              onChange={of.setShape}
            />
            {model.notFound && (
              <Slip>
                We couldn’t find that campaign, so this code opens your page.
              </Slip>
            )}
            <Section foot={cutWords(shape)}>
              <ValueRow label="Size">{paperSize(shape)}</ValueRow>
              {/* A code for one campaign is easily printed for another. */}
              {target ? (
                <ValueRow label="Opens">{label.replace(/^www\./, '')}</ValueRow>
              ) : null}
              <ListRow
                title="Design"
                value={design?.name ?? model.style.name}
                href={styleHref}
              />
            </Section>
            <Button
              full
              kind="purple"
              label="Print"
              busy={of.busy}
              disabled={wait !== null}
              onPress={() => void of.print()}
            />
            {shop && (
              <Section foot="An SVG file, sharp at any size.">
                <ListRow
                  title="File for a print shop"
                  ink="link"
                  busy={shop.saving}
                  onPress={() => void shop.save()}
                />
              </Section>
            )}
          </>
        }
      >
        <View
          testID="stage"
          style={[
            styles.room,
            { minHeight: tall + 40, backgroundColor: stageGround(t) },
          ]}
        >
          <Stage wait={wait} tall={tall}>
            {(side) => {
              const scale = Math.min(side / page[0], tall / page[1]);
              return (
                <View
                  accessible
                  accessibilityRole="image"
                  accessibilityLabel={`Preview. ${of.name} for ${label}`}
                  pointerEvents="none"
                  testID="paper"
                  style={[
                    styles.sheet,
                    { width: page[0] * scale, height: page[1] * scale },
                  ]}
                >
                  <WebView
                    source={{ html: of.html(scale) }}
                    originWhitelist={['*']}
                    javaScriptEnabled={false}
                    scrollEnabled={false}
                    style={styles.clear}
                  />
                </View>
              );
            }}
          </Stage>
        </View>
      </Columns>
    </Screen>
  );
}

/** How tall the sheet may stand, so the choices under it are in sight. */
const TALL = 250;
/** Beside them there is more room. */
const TALLER = 340;

const styles = StyleSheet.create({
  room: {
    justifyContent: 'center',
    paddingVertical: 20,
    marginBottom: STAGE_SPACE.sheet,
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  sheet: {
    alignSelf: 'center',
    backgroundColor: PAPER,
    boxShadow: '0 4px 18px #0000002e',
  },
  clear: { flex: 1, backgroundColor: 'transparent' },
});
