import { useEffect } from 'react';
import { Platform, TextInput } from 'react-native';
import {
  KeyboardController,
  KeyboardEvents,
} from 'react-native-keyboard-controller';

/** Longer than it takes to begin. */
const AGAIN_MS = 400;
const TIMES = 4;

/**
 * Android lets a call for the number pad pass while the window it is for has only just come in front, and says
 * nothing: the field has its edge and no keys. So it is asked again, until they come.
 */
export function useKeysAsked(front: boolean): void {
  useEffect(() => {
    if (Platform.OS !== 'android' || !front) return;
    let left = TIMES;
    const timer = setInterval(() => {
      if (KeyboardController.isVisible() || left-- === 0) return end();
      // It counts as typed in already, and a second call for the same field does nothing.
      const field = TextInput.State.currentlyFocusedInput();
      field?.blur();
      field?.focus();
    }, AGAIN_MS);
    const heard = KeyboardEvents.addListener('keyboardWillShow', () => end());
    const end = () => {
      clearInterval(timer);
      heard.remove();
    };
    return end;
  }, [front]);
}
