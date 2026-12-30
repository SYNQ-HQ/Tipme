import type { ComponentRef } from 'react';
import { ActionSheetIOS, Alert, findNodeHandle, type View } from 'react-native';

/** A question in the middle of the screen: the phone's own. */
export const Ask = {
  alert: (...said: Parameters<typeof Alert.alert>) => Alert.alert(...said),
  prompt: (...said: Parameters<typeof Alert.prompt>) => Alert.prompt(...said),
  /** Something that can't be taken back, asked by the row it is about. */
  sure: (
    row: ComponentRef<typeof View> | null,
    { words, yes }: { words: string; yes: string },
    then: () => void,
  ) =>
    ActionSheetIOS.showActionSheetWithOptions(
      {
        message: words,
        options: [yes, 'Cancel'],
        destructiveButtonIndex: 0,
        cancelButtonIndex: 1,
        anchor: findNodeHandle(row) ?? undefined,
      },
      (at) => {
        if (at === 0) then();
      },
    ),
};
/** The phone draws them. */
export const Asks = () => null;
