import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Bell } from '~/pad/bell-button';
import { Columns } from '~/pad/columns';
import { useAllPlaces, useColumns, usePad } from '~/pad/room';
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
  /** The buttons on the purple: under the balance, or beside it where there is room. */
  acts?: ReactNode;
  children?: ReactNode;
  /** What stands in a column of its own on a tablet; under the rest on a phone. */
  aside?: ReactNode;
  reads?: Reads;
  /** Whose place this is, when it isn't the person's own. */
  mark?: ReactNode;
  testID?: string;
}) {
  const { profile } = useShell();
  const pad = usePad();
  const wide = useColumns();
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
  return (
    <Screen
      // A person's own is "Home"; a business has its name.
      title={named && !mark ? 'Home' : title}
      testID={testID}
      reads={reads}
      columns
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
      <View testID="hero" style={[styles.hero, wide ? styles.across : null]}>
        <View style={wide ? styles.fill : null}>{hero}</View>
        {acts && <View style={wide ? styles.acts : styles.under}>{acts}</View>}
      </View>
      {/* What is under it spaces itself. */}
      <Spaced value={0}>
        <View>
          {aside ? (
            <Columns gap={0} aside={aside}>
              {children}
            </Columns>
          ) : (
            children
          )}
        </View>
      </Spaced>
    </Screen>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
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
  across: { flexDirection: 'row', alignItems: 'flex-end', gap: 32 },
  acts: { width: 350 },
  under: { marginTop: 16 },
});
