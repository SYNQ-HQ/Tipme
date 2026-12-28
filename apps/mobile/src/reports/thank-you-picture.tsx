import { Image } from 'expo-image';
import type { Ref } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import type { ViewHandle } from '~/qr/files';
import { BRAND } from '~/ui/theme';
import { Txt } from '~/ui/type';

/** 1,080 pixels a side, as the website's. */
const SIDE = 1080 / PixelRatio.get();

/**
 * The square picture a person shares: the heart, the count and their link. Nothing else is passed in, so a
 * supporter's name, a note or an amount can never reach it.
 */
export function ThankYouPicture({
  ref,
  words,
  link,
}: {
  ref: Ref<ViewHandle>;
  words: string;
  link: string;
}) {
  // One line each, drawn smaller when it is long. `foot` is where the letters stand, from the top.
  const line = (
    text: string,
    weight: 600 | 800,
    part: number,
    foot: number,
  ) => {
    const size = SIDE * part;
    return (
      <Txt
        center
        weight={weight}
        color={BRAND.black}
        numberOfLines={1}
        adjustsFontSizeToFit
        allowFontScaling={false}
        style={[
          styles.line,
          {
            top: SIDE * foot - size * 1.066,
            fontSize: size,
            lineHeight: size * 1.366,
          },
        ]}
      >
        {text}
      </Txt>
    );
  };
  return (
    <View
      ref={ref}
      testID="thank-you-picture"
      collapsable={false}
      style={styles.square}
    >
      <Image
        source={require('../../assets/heart/squeeze.webp')}
        style={styles.heart}
      />
      {line(words, 800, 74 / 1080, 0.815)}
      {line(link, 600, 38 / 1080, 0.88)}
    </View>
  );
}

const styles = StyleSheet.create({
  square: { width: SIDE, height: SIDE, backgroundColor: '#cdb4ff' },
  heart: {
    position: 'absolute',
    left: SIDE * 0.19,
    top: SIDE * 0.1,
    width: SIDE * 0.62,
    height: SIDE * 0.62,
  },
  line: { position: 'absolute', left: SIDE * 0.06, right: SIDE * 0.06 },
});
