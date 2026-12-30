import { useState } from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';
import { PagePicture } from '~/studio/page-picture';
import type { Drawn } from '~/studio/preview-payload';

/** What a phone lies on here: a step darker than a page. */
const MAT = { light: '#e6e4ec', dark: '#0c0c0e' } as const;
/** The phone round it, still there to see in the dark. */
const SHELL = { light: '#141416', dark: '#2e2e33' } as const;
const EDGE = 9;

/**
 * What people see, on a phone, on an iPad (the board, batches 27 and 28): as wide as a phone is, so nothing on it
 * is drawn smaller than they have it. Null while it is being read.
 */
export function Phone({
  editor,
  label,
  testID,
  top = 0,
}: {
  editor: Drawn | null;
  label: string;
  testID: string;
  /** Room for a bar over it. */
  top?: number;
}) {
  const dark = useColorScheme() === 'dark';
  const [room, setRoom] = useState({ width: 420, height: 780 });
  const size = {
    w: Math.floor(Math.min(350, room.width * 0.84)),
    h: Math.floor(Math.min(710, room.height - 2 * EDGE - 52)),
  };
  return (
    <View
      style={[
        styles.mat,
        { paddingTop: top, backgroundColor: MAT[dark ? 'dark' : 'light'] },
      ]}
    >
      <View
        style={styles.room}
        onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout)}
      >
        <View
          style={[
            styles.shell,
            { backgroundColor: SHELL[dark ? 'dark' : 'light'] },
          ]}
        >
          <View
            style={[styles.screen, { width: size.w, height: size.h }]}
            accessibilityState={editor ? undefined : { busy: true }}
          >
            {editor && (
              <PagePicture
                editor={editor}
                size={size}
                label={label}
                testID={testID}
              />
            )}
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  mat: { flex: 1 },
  room: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  shell: {
    padding: EDGE,
    borderRadius: 46 + EDGE,
    borderCurve: 'continuous',
    boxShadow: '0 24px 60px #0000003d',
  },
  screen: {
    borderRadius: 46,
    borderCurve: 'continuous',
    overflow: 'hidden',
    backgroundColor: '#ffffff',
  },
});
