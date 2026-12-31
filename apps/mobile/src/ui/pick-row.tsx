import DateTimePicker from '@expo/ui/community/datetime-picker';
import { useState } from 'react';
import { ListRow } from './list';
import type { PickRowProps } from './pick-row-props';
import { TextButton } from './press';
import { useTheme } from './theme';

const two = (n: number) => String(n).padStart(2, '0');
const DAY = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** A row that says a day or a time, and opens Google's own calendar or clock over the page to change it. */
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
  const [open, setOpen] = useState(false);
  const said =
    mode === 'date'
      ? DAY.format(value)
      : `${two(value.getHours())}:${two(value.getMinutes())}`;
  return (
    <>
      <ListRow
        testID={testID}
        title={title}
        value={said}
        onPress={() => setOpen(true)}
        end={
          remove && (
            <TextButton
              label="Remove"
              accessibilityLabel={remove.label}
              onPress={remove.onPress}
            />
          )
        }
      />
      {open && (
        <DateTimePicker
          mode={mode}
          is24Hour
          value={value}
          minimumDate={least}
          maximumDate={most}
          accentColor={t.link}
          themeVariant={t.dark ? 'dark' : 'light'}
          onValueChange={(_, at) => {
            setOpen(false);
            onPick(at);
          }}
          onDismiss={() => setOpen(false)}
        />
      )}
    </>
  );
}
