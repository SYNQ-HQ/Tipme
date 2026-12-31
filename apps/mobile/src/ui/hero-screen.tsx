import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Bell } from '~/pad/bell-button';
import { Columns } from '~/pad/columns';
import { useAllPlaces, usePad } from '~/pad/room';
import { useShell } from '~/shell/session';
import { Wordmark } from './avatar';
import { Face, Photo } from './parts';
import { Press } from './press';
import { Screen, type Reads } from './screen';
import { Spaced } from './spaced';
import { BRAND, TAP } from './theme';

/**
 * The first page of someone's place: its money on a purple card, and the rest on a quiet page. In the bar are
 * whose place it is, the bell, and the account.
 */
export function HeroScreen({
  title,
  hero,
  acts,
  aside,
  children,
  reads,
  mark,
  testID,
}: {
  /** What a screen reader calls the page. */
  title: string;
  hero: ReactNode;
  /** The buttons on the purple, under the balance. */
  acts?: ReactNode;
  children?: ReactNode;
  /** What stands in a column of its own on a tablet; under the rest on a phone. Null while that is being read. */
  aside?: ReactNode;
  reads?: Reads;
  /** Whose place this is, when it isn't the person's own. */
  mark?: ReactNode;
  testID?: string;
}) {
  const { profile } = useShell();
  const pad = usePad();
  // With every place named at the side, TipMe's mark is over them: here is the name of this one.
  const named = useAllPlaces();
  const face =
    mark ??
    (profile ? (
      <Photo
        who={{
          name: profile.displayName,
          avatarPath: profile.avatarPath ?? null,
        }}
        size={32}
      />
    ) : (
      <Face size={32} />
    ));
  const two = aside !== undefined && aside !== false;
  // It keeps to the first column, over what is under it.
  const money = (
    <View testID="hero" style={styles.hero}>
      {hero}
      {acts && <View style={styles.under}>{acts}</View>}
    </View>
  );
  return (
    <Screen
      // A person's own is "Home"; a business has its name.
      title={named && !mark ? 'Home' : title}
      testID={testID}
      reads={reads}
      columns={two}
      mark={named ? undefined : <Wordmark height={26} />}
      end={
        <>
          {/* The bell is about their own page. */}
          {!mark && <Bell white={false} />}
          {/* A tablet has the account at the foot of its strip. */}
          {!pad && (
            <Press
              href="/dashboard/more"
              accessibilityLabel="Your account"
              style={styles.me}
            >
              {face}
            </Press>
          )}
        </>
      }
    >
      {/* What is under it spaces itself. */}
      <Spaced value={0}>
        <View>
          {two ? (
            <Columns gap={0} aside={aside}>
              {money}
              {children}
            </Columns>
          ) : (
            <>
              {money}
              {children}
            </>
          )}
        </View>
      </Spaced>
    </Screen>
  );
}

const styles = StyleSheet.create({
  me: {
    width: TAP,
    height: TAP,
    borderRadius: TAP / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hero: {
    backgroundColor: BRAND.purple,
    borderRadius: 32,
    padding: 20,
    marginBottom: 14,
    overflow: 'hidden',
  },
  under: { marginTop: 16 },
});
