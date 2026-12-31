import { Stack, useRouter } from 'expo-router';
import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  cubicBezier,
  useReducedMotion,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQr } from '@/app/dashboard/qr/use-qr';
import { PRO } from '@/lib/dashboard-nav';
import { developerHref } from '@/lib/developers/developer-paths';
import { useDeveloperOpen } from '@/lib/developers/use-developer-open';
import { PAGE_LINK, printHref } from '@/lib/poster-qr';
import { Columns } from '~/pad/columns';
import { Changing } from '~/pad/inspector';
import { QR } from '~/pad/places';
import { useColumns, usePad } from '~/pad/room';
import { Icon } from '~/ui/icon';
import { ListRow, Section } from '~/ui/list';
import { Slip } from '~/ui/parts';
import { Button, IconButton, TextButton } from '~/ui/press';
import { Pull } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { HALF } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { CodePicture, CORNER, SquareCard, Stage } from './card';
import { DesignSheet } from './design-sheet';
import { FullScreen } from './full-screen';
import { useQrCard } from './use-card';

/** QR: the code first, then what it opens and how it looks. `start`: the campaign whose code it opens on. */
export const MyQr = ({ start }: { start: string }) => (
  // Another campaign's QR is another visit: its link is the one chosen first.
  <Whole key={start} start={start} />
);

function Whole({ start }: { start: string }) {
  const t = useTheme();
  const router = useRouter();
  const model = useQr({ start });
  const { profile, design, previewing, target, targets, trying } = model;
  const developers = useDeveloperOpen();
  const { colour, card, wait, sending, send, copy, picture } = useQrCard(model);
  const [full, setFull] = useState(false);
  const [designing, setDesigning] = useState(false);
  const spot = useRef<ComponentRef<typeof View>>(null);
  // How far down the small code goes, on a page that had been scrolled.
  const [down, setDown] = useState(0);
  const { top } = useSafeAreaInsets();
  // On an iPad the design is chosen in a pane beside the code, which is then all there is on the page.
  const pad = usePad();
  const beside = useColumns();
  const raised = designing && !pad;

  const looks = design?.name ?? model.style.name;
  const names = targets.map(({ id, name }) => ({
    id,
    name: id === PAGE_LINK ? 'Your page' : name,
  }));
  const opens = names.find((one) => one.id === target)?.name ?? '';
  const link = model.label.replace(/^www\./, '');
  const openDesign = () => {
    spot.current?.measureInWindow((_x, y) =>
      setDown(Math.max(0, top + HEAD - y)),
    );
    setDesigning(true);
  };
  const code = (
    <Stage wait={wait}>
      {(side) => (
        <SquareCard
          side={side}
          corner={CORNER}
          card={card}
          handle={profile.handle}
          lettered={model.lettered}
        >
          {(inside) => <CodePicture model={model} side={inside} />}
        </SquareCard>
      )}
    </Stage>
  );
  const show = (
    <Button
      full
      kind="purple"
      style={styles.full}
      label="Show full screen"
      disabled={wait !== null}
      onPress={() => setFull(true)}
    />
  );
  const named = trying.needsPro ? `${looks}, a Pro design` : looks;
  const sheet = (
    <DesignSheet
      model={model}
      cardColour={colour}
      open={designing}
      onClose={() => setDesigning(false)}
    />
  );
  return (
    <>
      {/* Android's pages draw their own. */}
      {Platform.OS === 'ios' && (
        <Stack.Screen options={{ headerShown: !(designing && pad) }} />
      )}
      <Screen
        columns
        title={QR}
        end={
          designing || previewing ? undefined : (
            <IconButton
              plain
              icon="share"
              label="Share your code"
              onPress={
                wait !== null || sending ? undefined : () => void send(false)
              }
            />
          )
        }
      >
        <Columns
          aside={
            <>
              {beside && !previewing && show}
              {model.notFound && (
                <Slip>
                  We couldn’t find that campaign, so this code opens your page.
                </Slip>
              )}
              <Section
                foot={
                  target
                    ? 'Tips from this code count under this campaign.'
                    : undefined
                }
              >
                <Pull
                  groups={[
                    names.map((one) => ({
                      label: one.name,
                      on: one.id === target,
                      onPress: () => model.setTarget(one.id),
                    })),
                    [
                      {
                        label: 'New campaign',
                        icon: 'plus',
                        onPress: () =>
                          router.push('/dashboard/campaigns/new' as never),
                      },
                    ],
                  ]}
                >
                  <ListRow
                    title="Opens"
                    value={opens}
                    label={`Opens: ${opens}`}
                    end={
                      <Icon
                        name="updown"
                        color={t.cardQuiet}
                        size={13}
                        width={3}
                      />
                    }
                  />
                </Pull>
                <ListRow
                  title="Design"
                  value={looks}
                  chev
                  onPress={openDesign}
                />
              </Section>
              <Section>
                {!previewing && (
                  <ListRow title="Print" href={printHref('a6', target)} />
                )}
                <ListRow
                  title="Campaigns"
                  value={
                    targets.length > 1 ? String(targets.length - 1) : undefined
                  }
                  href="/dashboard/campaigns"
                />
                {developers && (
                  <ListRow
                    title="Tip button for a website"
                    href={`${developerHref.button}?from=qr&tab=qr`}
                  />
                )}
                {developers && (
                  <ListRow title="Developers" href={developerHref.home} />
                )}
              </Section>
            </>
          }
        >
          <View ref={spot} collapsable={false} style={styles.top}>
            <Raised up={raised} down={down}>
              {code}
            </Raised>
            {raised ? (
              <Named down={down}>{named}</Named>
            ) : previewing && design ? (
              <View style={styles.preview}>
                <Txt
                  kind="strong"
                  color={t.ink}
                  center
                  accessibilityRole="header"
                >
                  {`${design.name} is a Pro design`}
                </Txt>
                <Txt kind="small" color={t.cardQuiet} center>
                  This is a preview. It doesn’t open your page, so don’t print
                  it.
                </Txt>
                <Button full kind="purple" label="Get Pro" href={PRO} />
              </View>
            ) : (
              <>
                <View style={styles.link}>
                  <TextButton
                    label={
                      <Txt kind="small" color={t.cardQuiet}>
                        {link}
                      </Txt>
                    }
                    accessibilityLabel={`Copy link, ${link}`}
                    onPress={() => void copy()}
                  />
                </View>
                {!beside && show}
              </>
            )}
          </View>
        </Columns>
        {!pad && sheet}
      </Screen>
      {pad && designing && (
        <Changing pane={sheet}>
          {code}
          <Txt
            kind="small"
            color={t.cardQuiet}
            center
            accessibilityLiveRegion="polite"
          >
            {named}
          </Txt>
        </Changing>
      )}
      {picture}
      <FullScreen
        model={model}
        open={full && wait === null}
        onClose={() => setFull(false)}
      />
    </>
  );
}

/** The bar and the page's large name. */
const HEAD = Platform.OS === 'android' ? 72 : 96;
/** What stands under the small code: its design's name, with room around it. */
const NAME = 44;

/** The code, small enough while it is being designed to stand between the page's name and the sheet. */
function Raised({
  up,
  down,
  children,
}: {
  up: boolean;
  down: number;
  children: ReactNode;
}) {
  const { width, height } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  const still = useReducedMotion();
  const side = width - 32;
  const room = height * (1 - HALF) - top - HEAD - NAME;
  const small = Math.min(1, Math.max(110, room) / side);
  return (
    <Animated.View
      style={[
        styles.raised,
        still ? null : MOVING,
        {
          transform: [{ translateY: up ? down : 0 }, { scale: up ? small : 1 }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** The design's name, under the small code. */
function Named({ down, children }: { down: number; children: string }) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  const room = Math.max(110, height * (1 - HALF) - top - HEAD - NAME);
  return (
    <Txt
      kind="small"
      color={t.cardQuiet}
      center
      accessibilityLiveRegion="polite"
      style={[styles.named, { top: down + Math.min(width - 32, room) + 10 }]}
    >
      {children}
    </Txt>
  );
}

/** The sheet's own way of coming up. */
const MOVING = {
  transitionProperty: 'transform',
  transitionDuration: 350,
  transitionTimingFunction: cubicBezier(0.32, 0.72, 0, 1),
} as const;

const styles = StyleSheet.create({
  top: { gap: 4 },
  link: { alignSelf: 'center' },
  full: { marginBottom: 6 },
  raised: { transformOrigin: 'top' },
  named: { position: 'absolute', left: 0, right: 0 },
  preview: { gap: 10, marginTop: 14 },
});
