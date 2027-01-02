import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Dimensions,
  findNodeHandle,
  StyleSheet,
  View,
  type ViewProps,
} from 'react-native';
import {
  KeyboardControllerNative,
  KeyboardEvents,
} from 'react-native-keyboard-controller';
import Animated, { useReducedMotion } from 'react-native-reanimated';

/**
 * The buttons under a page on an iPad's sheet. The iPad moves the whole sheet up to clear its keyboard, so they
 * go up only by what the keys still cover of it: often nothing. `offset.opened`: the room already under them.
 */
export function SheetFoot({
  offset: { opened },
  style,
  children,
  ...rest
}: ViewProps & { offset: { opened: number } }) {
  const floor = useRef<ComponentRef<typeof View>>(null);
  const [lift, setLift] = useState(0);
  const still = useReducedMotion();
  useEffect(() => {
    // The newest word from the keyboard: an answer to an older one is dropped.
    let latest = 0;
    const clear = ({ height }: { height: number }) => {
      const mine = ++latest;
      const tag = findNodeHandle(floor.current);
      if (!tag) return;
      KeyboardControllerNative.viewPositionInWindow(tag)
        .then(({ y, height: own }) => {
          if (mine !== latest) return;
          const keys = Dimensions.get('window').height - height;
          setLift(Math.max(0, y + own - keys - opened));
        })
        // Gone meanwhile: nothing to lift.
        .catch(() => undefined);
    };
    // Once as it comes, and once it's there and the sheet has stopped.
    const heard = [
      KeyboardEvents.addListener('keyboardWillShow', clear),
      KeyboardEvents.addListener('keyboardDidShow', clear),
      KeyboardEvents.addListener('keyboardWillHide', () => {
        latest += 1;
        setLift(0);
      }),
    ];
    return () => {
      latest += 1;
      for (const one of heard) one.remove();
    };
  }, [opened]);
  return (
    <>
      <View
        ref={floor}
        collapsable={false}
        pointerEvents="none"
        style={styles.floor}
      />
      <Animated.View
        {...rest}
        style={[
          style,
          {
            transform: [{ translateY: -lift }],
            transitionProperty: 'transform',
            transitionDuration: still ? 0 : 250,
            transitionTimingFunction: 'ease-out',
          },
        ]}
      >
        {children}
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  floor: { position: 'absolute', bottom: 0, left: 0, width: 1, height: 1 },
});
