import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon } from '~/ui/icon';
import { Press } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { NativePreview } from './native-preview';
import type { Drawn } from './preview-payload';
import { WebPreview } from './web-preview';

/**
 * A page as the website draws it, or by the app when that can't be had. It scrolls, and is never typed on.
 * `low`: the strip an iPhone has room for, with `under` of its foot covered by what stands below it.
 */
export function PagePicture({
  editor,
  size,
  label,
  testID,
  low = false,
  under = 0,
}: {
  editor: Drawn;
  size: { w: number; h: number };
  label: string;
  testID: string;
  low?: boolean;
  under?: number;
}) {
  const t = useTheme();
  const [failed, setFailed] = useState(false);
  return (
    <View style={{ height: size.h }}>
      <View
        testID={testID}
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        style={[styles.page, { width: size.w, height: size.h }]}
      >
        {failed ? (
          <NativePreview editor={editor} size={size} />
        ) : (
          <WebPreview
            editor={editor}
            size={size}
            low={low}
            marks={false}
            onFail={() => setFailed(true)}
          />
        )}
      </View>
      {failed && (
        <View style={[styles.simple, { bottom: under + 8 }]}>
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
  simple: { position: 'absolute', right: 10 },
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
