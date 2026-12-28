import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { dateTimeOf, longDateOf } from '@/lib/lagos-time';
import { Choices } from '~/ui/parts';
import { Icon } from '~/ui/icon';
import { Press, buzz } from '~/ui/press';
import { BRAND, TAP, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Fold } from './parts';

/** One of a list that is too long to lay out: its name, then the choices under it. */
export function Select<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  disabled?: boolean;
}) {
  const now = options.find((option) => option.id === value);
  return (
    <Fold
      label={label}
      now={now?.label ?? 'Choose'}
      empty={!now}
      disabled={disabled}
    >
      {(close) => (
        <Choices
          label={label}
          options={options}
          value={value}
          onChange={(next) => {
            onChange(next);
            close();
          }}
        />
      )}
    </Fold>
  );
}

const two = (n: number) => String(n).padStart(2, '0');
const noon = (day: string) => `${day}T11:00:00Z`;

/** A day, as 2026-12-27, chosen on a month: the phone's kit has no date field. '' when none is. */
export function DayField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: string;
  min?: string;
  max: string;
  onChange: (day: string) => void;
}) {
  return (
    <Fold
      label={label}
      now={value ? dateTimeOf(noon(value)).split(',')[0]! : 'Any day'}
      empty={!value}
    >
      {(close) => (
        <Month
          value={value}
          min={min}
          max={max}
          onChange={(day) => {
            onChange(day);
            close();
          }}
        />
      )}
    </Fold>
  );
}

function Month({
  value,
  min = '',
  max,
  onChange,
}: {
  value: string;
  min?: string;
  max: string;
  onChange: (day: string) => void;
}) {
  const t = useTheme();
  const [shown, setShown] = useState((value || max).slice(0, 7));
  const [year, month] = shown.split('-').map(Number) as [number, number];
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const before = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const move = (by: number) => {
    const to = new Date(Date.UTC(year, month - 1 + by, 1));
    setShown(`${to.getUTCFullYear()}-${two(to.getUTCMonth() + 1)}`);
  };
  return (
    <View>
      <View style={styles.month}>
        <Turn label="The month before" back onPress={() => move(-1)} />
        <Txt kind="strong" color={t.sheetInk} accessibilityLiveRegion="polite">
          {longDateOf(noon(`${shown}-01`)).replace(/^\d+ /, '')}
        </Txt>
        {shown < max.slice(0, 7) ? (
          <Turn label="The month after" onPress={() => move(1)} />
        ) : (
          <View style={styles.none} />
        )}
      </View>
      <View style={styles.days}>
        {Array.from({ length: before }, (_, i) => (
          <View key={`before-${i}`} style={styles.day} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const day = `${shown}-${two(i + 1)}`;
          const off = day > max || day < min;
          const on = day === value;
          return (
            <View key={day} style={styles.day}>
              <Press
                disabled={off}
                accessibilityLabel={longDateOf(noon(day))}
                accessibilityState={{ selected: on, disabled: off }}
                onPress={() => {
                  buzz.step();
                  onChange(day);
                }}
                style={[
                  styles.dayFace,
                  on && { backgroundColor: BRAND.purple },
                ]}
              >
                <Txt
                  kind="small"
                  weight={700}
                  color={on ? BRAND.white : t.sheetInk}
                  style={off ? { opacity: 0.35 } : undefined}
                  maxFontSizeMultiplier={1.3}
                >
                  {String(i + 1)}
                </Txt>
              </Press>
            </View>
          );
        })}
      </View>
    </View>
  );
}

function Turn({
  label,
  back,
  onPress,
}: {
  label: string;
  back?: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Press accessibilityLabel={label} onPress={onPress} style={styles.dayFace}>
      <Icon name="chev" color={t.sheetInk} flip={back} />
    </Press>
  );
}

const styles = StyleSheet.create({
  month: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  none: { width: TAP },
  days: { flexDirection: 'row', flexWrap: 'wrap' },
  day: { width: `${100 / 7}%`, alignItems: 'center' },
  dayFace: {
    width: TAP,
    height: TAP,
    borderRadius: TAP / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
