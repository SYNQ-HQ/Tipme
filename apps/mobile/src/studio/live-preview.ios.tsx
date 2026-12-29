import { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { Icon } from '~/ui/icon';
import { Press } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { NativePreview } from './native-preview';
import { WebPreview } from './web-preview';

/** The panel under it covers this much of its foot. */
const UNDER = 26;

/** The person's own page as the draft draws it, the width of the phone: it scrolls, and is never typed on. */
export function LivePreview({ editor }: { editor: StudioEditorModel }) {
  const t = useTheme();
  const phone = useWindowDimensions();
  const [failed, setFailed] = useState(false);
  const size = {
    w: phone.width,
    h: Math.round(Math.min(280, phone.height * 0.34)) + UNDER,
  };
  return (
    <View style={{ height: size.h }}>
      <View
        testID="studio-preview"
        accessible
        accessibilityRole="image"
        accessibilityLabel="Preview of your page"
        style={[styles.page, { width: size.w, height: size.h }]}
      >
        {failed ? (
          <NativePreview editor={editor} size={size} />
        ) : (
          <WebPreview
            editor={editor}
            size={size}
            low
            onFail={() => setFailed(true)}
          />
        )}
      </View>
      {failed && (
        <View style={styles.simple}>
          <Press
            accessibilityLabel="A simple preview. Try the full one again"
            onPress={() => setFailed(false)}
            style={[styles.again, { backgroundColor: t.card }]}
          >
            <Icon name="undo" color={t.link} size={14} />
            <Txt kind="tiny" color={t.link}>
              Simple preview
            </Txt>
          </Press>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { overflow: 'hidden' },
  simple: { position: 'absolute', right: 10, bottom: UNDER + 8 },
  again: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 22,
    boxShadow: '0 1px 8px #00000026',
  },
});
