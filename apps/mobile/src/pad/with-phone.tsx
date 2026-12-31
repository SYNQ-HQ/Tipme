import type { ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useLivePage } from '~/studio/live-page';
import { Phone } from './phone';
import { isPad, useRoom } from './room';
import { usePageWidth, WidthContext } from './width';

/** How much of the room the pages take. */
const SHARE =
  Platform.OS === 'android'
    ? ({ wide: 0.52, upright: 1, phone: 1 } as const)
    : ({ wide: 0.46, upright: 0.52, phone: 1 } as const);

/**
 * The Page tab on an iPad: its pages at the left, whichever is open, and at the right what people see, on a phone.
 * An iPhone, and a narrow window, have only the pages.
 */
export function WithPhone({ children }: { children: ReactNode }) {
  return isPad() ? <Sides>{children}</Sides> : children;
}

function Sides({ children }: { children: ReactNode }) {
  const room = useRoom();
  const width = usePageWidth();
  const own = width === null ? null : Math.round(width * SHARE[room]);
  const beside = SHARE[room] < 1 && own !== null;
  return (
    <View style={styles.sides}>
      <WidthContext value={own}>
        <View testID="page-side" style={beside ? { width: own } : styles.fill}>
          {children}
        </View>
      </WidthContext>
      {beside && <Live />}
    </View>
  );
}

const Live = () => (
  <Phone
    editor={useLivePage()}
    label="How your page looks"
    testID="page-phone"
  />
);

const styles = StyleSheet.create({
  sides: { flex: 1, flexDirection: 'row' },
  fill: { flex: 1 },
});
