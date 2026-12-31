import { useEffect, useRef, type ReactNode } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  SlideInRight,
  SlideOutRight,
  useReducedMotion,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SheetInside, type SheetProps } from '~/ui/sheet';
import { StandsOn } from '~/ui/stands-on';
import { RADIUS, useTheme } from '~/ui/theme';
import { GridSide } from '~/ui/tiles';
import { readFrom, type TextHandle } from '~/ui/type';
import { useRoom, useSidebar } from './room';

/** How wide the pane is: beside the sidebar, and where the page has the whole window. */
const WIDE = { beside: 380, alone: 340 } as const;
const GAPS = 24;
/** At its sides, and the line it begins with. */
const EDGES = 33;
/** The ring round a picture. */
const RING = 10;

/** Android's is a page of its own with round corners, clear of the edges, and no wider than the window allows. */
const FLOATS = Platform.OS === 'android';
const SHARE = 0.54;
function useWide(): number {
  const sidebar = useSidebar();
  const upright = useRoom() === 'upright';
  const { width } = useWindowDimensions();
  if (!FLOATS) return WIDE[sidebar === 'beside' ? 'beside' : 'alone'];
  return upright ? Math.min(WIDE.beside, Math.round(width * SHARE)) : 380;
}

/** How wide a picture is, three across a pane this wide. */
export const pictureSide = (width: number): number =>
  Math.floor((width - EDGES - GAPS) / 3) - RING;

/**
 * What a sheet over the lower half of an iPhone is on an iPad: a pane at the right, with what is being changed
 * large beside it (the board, batches 27 and 28).
 */
export function Inspector({
  open,
  onClose,
  busy = false,
  held: _,
  onHeldDismiss: __,
  half: ___,
  testID = 'inspector',
  ...inside
}: SheetProps) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const heading = useRef<TextHandle>(null);
  const width = useWide();
  // A screen reader starts at the pane's name, once it is in its place.
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => readFrom(heading.current), 350);
    return () => clearTimeout(timer);
  }, [open]);
  if (!open) return null;
  return (
    <Animated.View
      testID={testID}
      entering={
        still
          ? FadeIn.duration(150)
          : SlideInRight.springify().duration(300).dampingRatio(1)
      }
      exiting={still ? FadeOut.duration(120) : SlideOutRight.duration(200)}
      style={[
        styles.pane,
        {
          width,
          backgroundColor: t.sheet,
          ...(FLOATS
            ? {
                marginTop: insets.top,
                marginBottom: Math.max(GAPS, insets.bottom),
              }
            : {
                paddingTop: Math.max(0, insets.top - 6),
                borderLeftColor: t.cardLine,
              }),
        },
      ]}
    >
      <StandsOn value="sheet">
        <GridSide value={pictureSide(width)}>
          <SheetInside
            {...inside}
            half
            pane
            heading={heading}
            busy={busy}
            onLeave={busy ? null : onClose}
          />
        </GridSide>
      </StandsOn>
    </Animated.View>
  );
}

/** The page while something on it is being changed: that alone, in the middle, and the pane beside it. */
export function Changing({
  children,
  pane,
}: {
  children: ReactNode;
  pane: ReactNode;
}) {
  const t = useTheme();
  return (
    <View accessibilityViewIsModal style={StyleSheet.absoluteFill}>
      {/* What fades is behind the pane: glass is not drawn inside something that does. */}
      <Animated.View
        entering={FadeIn.duration(150)}
        exiting={FadeOut.duration(150)}
        style={[StyleSheet.absoluteFill, { backgroundColor: t.ground }]}
      />
      <View style={styles.sides}>
        <Animated.View
          testID="designed"
          entering={FadeIn.duration(150)}
          exiting={FadeOut.duration(150)}
          style={styles.middle}
        >
          <View style={styles.shown}>{children}</View>
        </Animated.View>
        {pane}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pane: FLOATS
    ? {
        marginRight: GAPS,
        borderRadius: RADIUS.sheet,
        paddingTop: 8,
        overflow: 'hidden',
      }
    : { borderLeftWidth: StyleSheet.hairlineWidth },
  sides: { flex: 1, flexDirection: 'row' },
  middle: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  shown: { width: '100%', maxWidth: 420, gap: 12 },
});
