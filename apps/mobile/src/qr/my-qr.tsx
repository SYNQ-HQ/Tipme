import { useCallback, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedReaction,
  useAnimatedRef,
  useScrollOffset,
  useSharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useQr } from '@/app/dashboard/qr/use-qr';
import { PRO } from '@/lib/dashboard-nav';
import { developerHref } from '@/lib/developers/developer-paths';
import { useDeveloperOpen } from '@/lib/developers/use-developer-open';
import { printHref, qrFileName } from '@/lib/poster-qr';
import { TopRow } from '~/shell/top';
import { Icon } from '~/ui/icon';
import { Columns, Panel, Row, Stack } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme, useWide } from '~/ui/theme';
import { say } from '~/ui/toast';
import { readFrom, Txt, type TextHandle } from '~/ui/type';
import { CodePicture, SquareCard, Stage } from './card';
import { saveSvg } from './files';
import { FullScreen } from './full-screen';
import { QrOptions } from './options';
import { PinnedCode } from './pinned';
import { useQrCard } from './use-card';

/** My QR: one square card, everywhere the same. `start`: the campaign whose code it opens on. */
export const MyQr = ({ start }: { start: string }) => (
  // Another campaign's QR is another visit: its link is the one chosen first.
  <Whole key={start} start={start} />
);

function Whole({ start }: { start: string }) {
  const t = useTheme();
  const wide = useWide();
  const model = useQr({ start });
  const { profile, design, previewing, target } = model;
  const developers = useDeveloperOpen();
  const { look, colour, card, wait, sending, send, copy, picture } =
    useQrCard(model);
  const [full, setFull] = useState(false);
  const [saving, setSaving] = useState(false);
  const heading = useRef<TextHandle>(null);
  const pin = usePin();

  const shopFile = async () => {
    if (saving) return;
    setSaving(true);
    const how = await saveSvg(
      model.printSvg(),
      qrFileName(profile.handle, target, 'svg'),
    );
    setSaving(false);
    if (how === 'saved') say('File saved');
    if (how === 'failed') say('We couldn’t make the file. Please try again.');
  };

  const code = (
    <Stack>
      <Panel testID="your-code">
        <View onLayout={pin.squareAt}>
          <Stage wait={wait}>
            {(side) => (
              <SquareCard
                side={side}
                card={card}
                handle={profile.handle}
                lettered={model.lettered}
              >
                {(inside) => <CodePicture model={model} side={inside} />}
              </SquareCard>
            )}
          </Stage>
        </View>
        {previewing && design ? (
          <View style={styles.under}>
            <Txt
              kind="panel"
              color={t.sheetInk}
              center
              accessibilityRole="header"
            >
              {`${design.name} is a Pro design`}
            </Txt>
            <Txt color={t.sheetQuiet} center>
              This is a preview. It doesn’t open your page, so don’t print it.
            </Txt>
            <Button full kind="purple" label="Upgrade to use it" href={PRO} />
            <Button
              full
              kind="quiet"
              label="Use a free style"
              onPress={() => model.setLooking(null)}
            />
          </View>
        ) : (
          <View style={styles.under}>
            <Txt weight={600} color={t.sheetInk} center>
              {model.label}
            </Txt>
            <Button
              full
              kind="purple"
              icon="qr"
              label="Show full screen"
              disabled={wait !== null}
              onPress={() => setFull(true)}
            />
            <View style={styles.acts}>
              <Button
                small
                kind="quiet"
                label="Share"
                disabled={wait !== null || sending}
                onPress={() => void send(false)}
              />
              <Button
                small
                kind="quiet"
                label="Save picture"
                disabled={wait !== null || sending}
                onPress={() => void send(true)}
              />
              {wait === null && (
                <Button
                  small
                  kind="quiet"
                  label="Print"
                  href={printHref('a6', target)}
                />
              )}
              <Button
                small
                kind="quiet"
                label="Copy link"
                onPress={() => void copy()}
              />
            </View>
          </View>
        )}
      </Panel>
      {(!design || developers) && (
        <Panel style={styles.more}>
          {!design && (
            <Row
              on="sheet"
              first
              title="File for a print shop"
              small="SVG, stays sharp at any size"
              label="File for a print shop. SVG, stays sharp at any size"
              end={<Icon name="down" color={t.sheetQuiet} size={18} />}
              disabled={saving}
              onPress={() => void shopFile()}
            />
          )}
          {developers && (
            <Row
              on="sheet"
              first={design !== null}
              title="Tip button for your website"
              href={`${developerHref.button}?from=qr&tab=qr`}
            />
          )}
        </Panel>
      )}
    </Stack>
  );
  const options = (
    <QrOptions
      model={model}
      cardColour={colour}
      dark={look === 'dark' && model.cardColour === null}
    />
  );
  return (
    <>
      <Screen root top={<TopRow />} scrollRef={pin.scroll}>
        <View onLayout={pin.pageAt}>
          <Txt
            ref={heading}
            kind="title"
            color={t.ink}
            accessibilityRole="header"
            style={styles.title}
          >
            My QR
          </Txt>
          {wide ? (
            <Columns>
              {options}
              {code}
            </Columns>
          ) : (
            // The code first: it is what people come for.
            <Stack>
              {code}
              {options}
            </Stack>
          )}
        </View>
      </Screen>
      {picture}
      {pin.past && !wide && (
        <PinnedCode
          model={model}
          card={card}
          onPress={() => {
            pin.toTop();
            readFrom(heading.current);
          }}
        />
      )}
      <FullScreen
        model={model}
        card={card}
        open={full && wait === null}
        onClose={() => setFull(false)}
      />
    </>
  );
}

/** Whether the big code has scrolled off the top, all but its last quarter. */
function usePin() {
  const scroll = useAnimatedRef<Animated.ScrollView>();
  const y = useScrollOffset(scroll);
  const page = useSharedValue(0);
  const square = useSharedValue(Number.POSITIVE_INFINITY);
  const [past, setPast] = useState(false);
  useAnimatedReaction(
    () => y.get() > page.get() + square.get(),
    (now, before) => {
      if (now !== before) scheduleOnRN(setPast, now);
    },
  );
  return {
    scroll: scroll as never,
    past,
    pageAt: useCallback(
      (event: { nativeEvent: { layout: { y: number } } }) =>
        page.set(event.nativeEvent.layout.y + TITLE + EDGE),
      [page],
    ),
    squareAt: useCallback(
      (event: { nativeEvent: { layout: { height: number } } }) =>
        square.set(event.nativeEvent.layout.height * 0.75),
      [square],
    ),
    toTop: () => scroll.current?.scrollTo({ y: 0, animated: true }),
  };
}
/** The title's height with the gap under it, and the panel's own edge: what stands over the square. */
const TITLE = 54;
const EDGE = 24;

const styles = StyleSheet.create({
  title: { minHeight: TITLE - 10, marginBottom: 10 },
  under: { gap: 10, marginTop: 14 },
  acts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  more: { paddingVertical: 6 },
});
