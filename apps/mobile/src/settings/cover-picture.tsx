import { Image } from 'expo-image';
import { useId, useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, Path, Pattern, Rect } from 'react-native-svg';
import type { ResolvedCover } from '@tipme/contracts';
import { API_ORIGIN } from '@/lib/avatar-source';
import {
  coverView,
  fallbackHearts,
  type AnimatedView,
  type HeartsView,
} from '@/lib/cover-view';
import { WEB_ORIGIN } from '~/native/config';

// The brand heart by itself, as an animated cover's five hearts are drawn (components/profile/cover.tsx).
const HEART_BOX = '684 6 88 74';
const HEART =
  'M701.259 76.9553L701.236 77.167C737.151 92.0868 770.727 77.7807 769.62 56.2653C768.512 34.7487 741.619 36.1332 741.619 36.1332L741.525 36.0404C741.525 36.0404 742.479 9.12833 720.948 8.36497C699.419 7.60052 685.767 41.2835 701.259 76.9553Z';
/** The animated covers' measures are of a frame this tall. */
const FRAME = 170;

/** A page's cover, as a still picture: decoration, so nothing of it is read out. */
export function CoverPicture({
  cover,
  style,
}: {
  cover: ResolvedCover;
  style?: StyleProp<ViewStyle>;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const view = coverView(cover, API_ORIGIN);
  const src =
    view.kind === 'image'
      ? view.src.startsWith('/')
        ? `${WEB_ORIGIN}${view.src}`
        : view.src
      : null;
  const drawn = view.kind === 'image' ? fallbackHearts() : view;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.frame,
        { backgroundColor: src && failed !== src ? '#e6e4dc' : drawn.base },
        style,
      ]}
    >
      {src && failed !== src ? (
        <Image
          source={src}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          onError={() => setFailed(src)}
        />
      ) : drawn.kind === 'animated' ? (
        <Layers view={drawn} />
      ) : (
        <Hearts view={drawn} />
      )}
    </View>
  );
}

function Hearts({ view }: { view: HeartsView }) {
  const id = useId();
  const { tile, height } = view.layout;
  const paths = view.shapes.map((shape) => (
    <Path
      key={shape.transform}
      d={shape.d}
      transform={shape.transform}
      fill={shape.fill ?? 'none'}
      {...(shape.stroke
        ? { stroke: shape.stroke, strokeWidth: shape.strokeWidth ?? 1 }
        : {})}
    />
  ));
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox={`0 ${(height - 300) / 2} 1120 300`}
      preserveAspectRatio="xMidYMid slice"
    >
      {tile ? (
        <>
          <Defs>
            <Pattern
              id={id}
              width={tile.width}
              height={tile.height}
              patternUnits="userSpaceOnUse"
            >
              {paths}
            </Pattern>
          </Defs>
          <Rect x={0} y={-20} width={1120} height={340} fill={`url(#${id})`} />
        </>
      ) : (
        paths
      )}
    </Svg>
  );
}

function Layers({ view }: { view: AnimatedView }) {
  const [height, setHeight] = useState(0);
  const unit = height / FRAME;
  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={(e) => setHeight(e.nativeEvent.layout.height)}
    >
      {view.layers.map((layer) => (
        <Svg
          key={layer.x}
          viewBox={HEART_BOX}
          width={layer.size * unit}
          height={layer.size * unit}
          style={{
            position: 'absolute',
            left: `${layer.x}%`,
            bottom: layer.bottom * unit,
          }}
        >
          <Path d={HEART} fill={view.tone} />
        </Svg>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({ frame: { overflow: 'hidden' } });
