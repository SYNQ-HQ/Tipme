import { useEffect, useId, useState, type RefObject } from 'react';
import { StyleSheet, View } from 'react-native';
import { STUDIO_LIMITS as L, type StudioBlock } from '@tipme/contracts';
import {
  fitText,
  koboToNaira,
  nairaToKobo,
} from '@/app/dashboard/studio/blocks-model';
import { Field } from '~/ui/field';
import { Problem, SwitchRow } from '~/ui/parts';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import {
  dateInWords,
  dateOf,
  dateShown,
  dateTyped,
  isTime,
  timeTyped,
} from './when';

type Of<K extends StudioBlock['kind']> = Extract<StudioBlock, { kind: K }>;
export type Service = Of<'services'>['items'][number];
export type Event = Of<'events'>['items'][number];

/** What was typed, or the words for what is missing. */
type Read<T> = { ok: true; item: T } | { ok: false; missing: string };
type ServiceDraft = {
  name: string;
  detail: string;
  price: string;
  from: boolean;
};
type EventDraft = {
  date: string;
  time: string;
  title: string;
  place: string;
  note: string;
};
type Typing<D> = {
  now: D;
  set: <K extends keyof D>(key: K, value: D[K]) => void;
};

/** The forms holding something typed and not in the block yet: the sheet asks before it saves. */
export type Unsaved = RefObject<Set<string>>;

export const serviceDraft = (one?: Service): ServiceDraft => ({
  name: one?.name ?? '',
  detail: one?.detail ?? '',
  price: one ? koboToNaira(one.priceMinor) : '',
  from: one?.from === true,
});
export function readService(d: ServiceDraft): Read<Service> {
  const name = fitText(d.name, L.serviceName);
  const detail = fitText(d.detail, L.serviceDetail);
  const priceMinor = nairaToKobo(d.price);
  if (!name) return { ok: false, missing: 'Add the service’s name.' };
  if (!priceMinor)
    return {
      ok: false,
      missing: 'Add a price in whole naira, from ₦1 to ₦10,000,000.',
    };
  return {
    ok: true,
    item: {
      name,
      ...(detail ? { detail } : {}),
      priceMinor,
      ...(d.from ? { from: true as const } : {}),
    },
  };
}
export const ServiceFields = ({ now, set }: Typing<ServiceDraft>) => (
  <>
    <Line
      label="Name"
      max={L.serviceName}
      value={now.name}
      onChange={(v) => set('name', v)}
    />
    <Line
      label="Detail (optional)"
      max={L.serviceDetail}
      value={now.detail}
      onChange={(v) => set('detail', v)}
    />
    <Field
      label="Price in naira"
      lead="₦"
      keyboardType="number-pad"
      value={now.price}
      onChangeText={(v) => set('price', v)}
    />
    <SwitchRow
      on="sheet"
      first
      label="Show “from” before the price"
      value={now.from}
      onChange={(v) => set('from', v)}
    />
  </>
);

export const eventDraft = (one?: Event): EventDraft => ({
  date: one ? dateShown(one.date) : '',
  time: one?.time ?? '',
  title: one?.title ?? '',
  place: one?.place ?? '',
  note: one?.note ?? '',
});
export function readEvent(d: EventDraft): Read<Event> {
  const date = dateOf(d.date);
  const title = fitText(d.title, L.eventTitle);
  const place = fitText(d.place, L.eventPlace);
  const note = fitText(d.note, L.eventNote);
  if (!date) return { ok: false, missing: 'Add the date.' };
  // A browser's time field can't hold half a time; this one can, and must not drop it in silence.
  if (d.time && !isTime(d.time))
    return { ok: false, missing: 'Finish the time, or leave it empty.' };
  if (!title) return { ok: false, missing: 'Add what the event is.' };
  return {
    ok: true,
    item: {
      date,
      ...(d.time ? { time: d.time } : {}),
      title,
      ...(place ? { place } : {}),
      ...(note ? { note } : {}),
    },
  };
}
export function EventFields({ now, set }: Typing<EventDraft>) {
  const date = dateOf(now.date);
  return (
    <>
      <Field
        label="Date"
        keyboardType="number-pad"
        placeholder="Day/month/year"
        hint={date ? dateInWords(date) : 'For example, 14/02/2027'}
        value={now.date}
        onChangeText={(v) => set('date', dateTyped(v))}
      />
      <Field
        label="Time (optional)"
        keyboardType="number-pad"
        placeholder="Hours:minutes"
        hint="In 24 hours: 18:30 is half past six in the evening"
        value={now.time}
        onChangeText={(v) => set('time', timeTyped(v))}
      />
      <Line
        label="What it is"
        max={L.eventTitle}
        value={now.title}
        onChange={(v) => set('title', v)}
      />
      <Line
        label="Place (optional)"
        max={L.eventPlace}
        value={now.place}
        onChange={(v) => set('place', v)}
      />
      <Line
        label="Note (optional)"
        max={L.eventNote}
        value={now.note}
        onChange={(v) => set('note', v)}
      />
    </>
  );
}

const Line = ({
  label,
  max,
  value,
  onChange,
}: {
  label: string;
  max: number;
  value: string;
  onChange: (next: string) => void;
}) => (
  <Field
    label={label}
    maxLength={max}
    room={max - [...fitText(value, max)].length}
    value={value}
    onChangeText={onChange}
  />
);

/**
 * One item of a list, held here while it is typed and put in the block only once it is complete: as it is
 * typed, or by its button (`action`) when it is new.
 */
export function ItemForm<D extends object, T>({
  title,
  initial,
  Fields,
  read,
  unsaved,
  onSave,
  onRemove,
  action,
}: {
  title: string;
  initial: D;
  Fields: (typing: Typing<D>) => React.ReactNode;
  read: (draft: D) => Read<T>;
  unsaved: Unsaved;
  onSave: (item: T) => void;
  onRemove?: () => void;
  action?: string;
}) {
  const t = useTheme();
  const id = useId();
  const [draft, setDraft] = useState(initial);
  const [tried, setTried] = useState(false);
  const result = read(draft);
  const waiting = action
    ? JSON.stringify(draft) !== JSON.stringify(initial)
    : !result.ok;
  useEffect(() => {
    const all = unsaved.current;
    if (waiting) all.add(id);
    return () => void all.delete(id);
  }, [waiting, unsaved, id]);
  const set: Typing<D>['set'] = (key, value) => {
    const next = { ...draft, [key]: value };
    setDraft(next);
    if (action) return;
    const now = read(next);
    if (now.ok) onSave(now.item);
  };
  return (
    <View style={[styles.item, { borderColor: t.sheetLine }]}>
      <Txt kind="strong" color={t.sheetInk} accessibilityRole="header">
        {title}
      </Txt>
      <Fields now={draft} set={set} />
      {!result.ok && (tried || !action) && (
        <Problem>
          {action
            ? result.missing
            : `Not saved yet: ${result.missing.toLowerCase()}`}
        </Problem>
      )}
      <View style={styles.acts}>
        {action && (
          <Button
            label={action}
            kind="purple"
            small
            onPress={() => {
              setTried(true);
              if (!result.ok) return;
              onSave(result.item);
              setDraft(initial);
              setTried(false);
            }}
          />
        )}
        {onRemove && (
          <Button
            label="Remove"
            hint={title}
            kind="quiet"
            small
            onPress={onRemove}
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  item: { marginTop: 14, padding: 14, borderWidth: 1, borderRadius: 18 },
  acts: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
});
