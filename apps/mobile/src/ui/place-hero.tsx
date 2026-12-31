import type { ReactNode } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import {
  useAmountsHidden,
  writeAmountsHidden,
} from '@/components/dashboard-poster/hidden-amount';
import { formatNaira } from '@/lib/demo-amount';
import { CountingMoney } from '~/home/counting';
import { isPad, useColumns } from '~/pad/room';
import { Logo } from './avatar';
import { Icon, type IconName } from './icon';
import { Bone } from './parts';
import { IconButton, Pair } from './press';
import { BRAND } from './theme';
import { Txt } from './type';

// The purple top of a place that isn't the person's own page: a business, an organisation people give to
// (ui/hero-screen.ios.tsx holds it).

const WHITE = BRAND.white;

/** Its logo, or what kind of place it is; the account is behind it. */
export const PlaceMark = ({
  icon,
  name = '',
  src = null,
}: {
  icon: IconName;
  name?: string;
  src?: string | null;
}) => (
  <Logo
    name={name}
    src={src}
    size={36}
    letter={
      <View style={styles.mark}>
        <Icon name={icon} color={BRAND.purple} size={19} />
      </View>
    }
  />
);

export const PlaceName = ({ children }: { children: ReactNode }) => (
  <Txt
    kind="strong"
    color={WHITE}
    accessibilityRole="header"
    // An iPad has the mark in its sidebar, and in a small window the window's own buttons at that end of the bar.
    style={isPad() ? styles.under : styles.name}
  >
    {children}
  </Txt>
);

export function PlaceBalance({
  label,
  minor,
  testID,
}: {
  label: string;
  minor: string;
  testID: string;
}) {
  const hidden = useAmountsHidden();
  const columns = useColumns();
  return (
    <>
      <Txt color={WHITE}>{label}</Txt>
      <View style={[styles.line, columns ? styles.beside : null]}>
        <Txt
          testID={testID}
          kind="balance"
          color={WHITE}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.5}
          accessibilityLabel={hidden ? 'Amount hidden' : formatNaira(minor)}
          style={[styles.balance, columns ? styles.large : null]}
        >
          <CountingMoney minor={minor} />
        </Txt>
        <IconButton
          plain
          icon={hidden ? 'eyeOff' : 'eye'}
          label="Hide amounts"
          color={WHITE}
          selected={hidden}
          onPress={() => writeAmountsHidden(!hidden)}
        />
      </View>
    </>
  );
}

/** It didn't load: never ₦0. */
export const PlaceUnknown = ({ name }: { name?: string }) => (
  <>
    {name && <PlaceName>{name}</PlaceName>}
    <Txt color={WHITE}>Ready to withdraw</Txt>
    <Txt
      kind="balance"
      color={WHITE}
      accessibilityLabel="Not loaded"
      style={styles.balance}
    >
      —
    </Txt>
  </>
);

export const PlaceActions = ({ children }: { children: ReactNode }) => (
  <Pair>{children}</Pair>
);
/** `label`: what is loading, for a screen reader. */
export const BalanceBones = ({ label }: { label: string }) => (
  <View accessible accessibilityLabel={label} style={styles.bones}>
    <Bone height={16} width={130} on="purple" />
    <Bone height={46} width={220} on="purple" />
  </View>
);
export const ButtonBones = () =>
  Platform.OS === 'android' ? (
    <Bone height={56} on="purple" round />
  ) : (
    <PlaceActions>
      <Bone height={50} on="purple" round />
      <Bone height={50} on="purple" round />
    </PlaceActions>
  );
export const PlaceWaiting = ({
  name,
  label,
}: {
  name?: string;
  label: string;
}) => (
  <>
    {name && <PlaceName>{name}</PlaceName>}
    <BalanceBones label={label} />
  </>
);

const styles = StyleSheet.create({
  // Beside the mark in the bar, as the drawing has it.
  name: { marginTop: -42, marginBottom: 12, marginRight: 56 },
  under: { marginBottom: 12 },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  balance: { flexShrink: 1, letterSpacing: -0.96 },
  beside: { justifyContent: 'flex-start' },
  large: { fontSize: 60, lineHeight: 70 },
  bones: { gap: 10 },
  mark: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND.white,
  },
});
