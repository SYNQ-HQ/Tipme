import { usePreventRemove, useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Alert } from 'react-native';
import { Screen } from '~/ui/screen';

/**
 * A page of the Page tab that changes something: the tick keeps it and goes back, where the change shows. The
 * tick is grey until there is something to keep; going back without it asks first.
 */
export function EditPage({
  title,
  changed,
  busy,
  save,
  children,
  testID,
}: {
  title: string;
  changed: boolean;
  busy: boolean;
  /** True when it was saved. */
  save: () => Promise<unknown>;
  children: ReactNode;
  testID?: string;
}) {
  const router = useRouter();
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  usePreventRemove((changed || busy) && !leaving, ({ repeat }) => {
    // What is on its way is waited for.
    if (busy) return;
    Alert.alert('Discard changes?', undefined, [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => setLeaving(() => repeat),
      },
    ]);
  });
  // Once nothing holds the page any more.
  useEffect(() => leaving?.(), [leaving]);
  return (
    <Screen
      title={title}
      small
      held={busy}
      testID={testID}
      act={{
        label: 'Save',
        main: true,
        disabled: !changed || busy,
        onPress: async () => {
          if (await save()) setLeaving(() => () => router.back());
        },
      }}
    >
      {children}
    </Screen>
  );
}
