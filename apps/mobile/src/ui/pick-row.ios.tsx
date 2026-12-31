import DateTimePicker from '@expo/ui/community/datetime-picker';
import { ListRow } from './list';
import type { PickRowProps } from './pick-row-props';
import { TextButton } from './press';
import { BRAND, useTheme } from './theme';

/** A row with a day or a time in it, in the phone's own small picker. What is picked is in force at once. */
export function PickRow({
  title,
  mode,
  value,
  least,
  most,
  testID,
  onPick,
  remove,
}: PickRowProps) {
  const t = useTheme();
  return (
    <ListRow
      title={title}
      end={
        <>
          <DateTimePicker
            display="compact"
            accentColor={t.dark ? t.link : BRAND.purple}
            testID={testID}
            mode={mode}
            value={value}
            minimumDate={least}
            maximumDate={most}
            onValueChange={(_, at) => onPick(at)}
          />
          {remove && (
            <TextButton
              label="Remove"
              accessibilityLabel={remove.label}
              onPress={remove.onPress}
            />
          )}
        </>
      }
    />
  );
}
