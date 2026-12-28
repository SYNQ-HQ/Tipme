import { useState, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { studioScreen } from '@/lib/redesign-studio';
import { demoOn, subscribeDemo } from '~/demo/mode';
import { HAS_SERVER } from '~/native/config';
import { TextButton } from '~/ui/press';
import { useTheme, useWide } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { NativePreview } from './native-preview';
import { WebPreview } from './web-preview';

/** The page as the draft draws it, in a phone: a picture only, never typed on. */
export function Preview({ editor }: { editor: StudioEditorModel }) {
  const t = useTheme();
  const wide = useWide();
  const demo = useSyncExternalStore(subscribeDemo, demoOn);
  const [room, setRoom] = useState(330);
  const [failed, setFailed] = useState(false);
  const size = studioScreen(room, wide);
  const own = demo || !HAS_SERVER || failed;
  return (
    <View
      onLayout={(e) => setRoom(e.nativeEvent.layout.width)}
      style={styles.room}
    >
      <View
        testID="studio-preview"
        accessible
        accessibilityRole="image"
        accessibilityLabel="Preview of your page"
        style={[
          styles.shell,
          wide ? styles.wide : null,
          { borderColor: t.look === 'dark' ? '#2f2e33' : '#0b0b0b' },
        ]}
      >
        <View
          style={[
            styles.screen,
            wide ? styles.wideScreen : null,
            // Held here: the page inside scrolls, and must not stretch the phone it is drawn in.
            { width: size.w, height: size.h },
          ]}
        >
          {own ? (
            <NativePreview editor={editor} size={size} />
          ) : (
            <WebPreview
              editor={editor}
              size={size}
              onFail={() => setFailed(true)}
            />
          )}
        </View>
      </View>
      {own && (
        <Txt kind="tiny" weight={600} color={t.ink} center>
          A simple preview of your real page.
        </Txt>
      )}
      {failed && (
        <TextButton
          label="Try the full preview again"
          onPress={() => setFailed(false)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  room: { width: '100%', alignItems: 'center', gap: 6 },
  shell: {
    borderWidth: 9,
    borderRadius: 32,
    borderCurve: 'continuous',
    backgroundColor: '#0b0b0b',
    overflow: 'hidden',
  },
  wide: { borderRadius: 44 },
  screen: { borderRadius: 23, overflow: 'hidden' },
  wideScreen: { borderRadius: 34 },
});
