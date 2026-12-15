'use client';
// Market's logic, lifted unchanged out of page.tsx so today's page and the poster Market (plan
// 2026-12-14-ops-poster-platform) share one path: the reads, the form and the archive.
import { useEffect, useId, useState, type FormEvent } from 'react';
import type { MarketEntry } from '@tipme/contracts';
import { Button, Card, InputField, Slip, TextareaField } from '@tipme/ui';
import { opsFetch } from '@/lib/ops-staff-api';
import { CATEGORIES, seriesKey, type Point } from '@/lib/ops-market-words';

/** Today's form for one observation: its checks and request. */
export function ObservationForm({ onSaved }: { onSaved: () => void }) {
  const id = useId();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (key: string) => String(data.get(key) ?? '').trim();
    const value = text('value');
    setBusy(true);
    setError('');
    setSaved('');
    const result = await opsFetch<MarketEntry>('/v1/ops/market', {
      method: 'POST',
      body: {
        observedOn: text('observedOn'),
        category: text('category'),
        name: text('name'),
        metric: text('metric'),
        sourceUrl: text('sourceUrl'),
        ...(value ? { value: Number(value.replace(/,/g, '')) } : {}),
        ...(text('text') ? { text: text('text') } : {}),
        ...(text('note') ? { note: text('note') } : {}),
      },
    });
    setBusy(false);
    if (!result.ok) {
      setError(
        result.code === 'VALIDATION_FAILED'
          ? 'Please check the fields: a past date, a name, what was measured, and an https source link.'
          : 'That didn’t save. Please try again.',
      );
      return;
    }
    setSaved('Observation saved.');
    form.reset();
    onSaved();
  };
  return (
    <form className="settings-form" onSubmit={(e) => void submit(e)}>
      <InputField
        id={`${id}-date`}
        name="observedOn"
        type="date"
        label="Date observed"
        required
      />
      <div className="tm-field">
        <label htmlFor={`${id}-category`}>Category</label>
        <select
          id={`${id}-category`}
          name="category"
          className="tm-input"
          defaultValue="competitor"
        >
          {Object.entries(CATEGORIES).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <InputField
        id={`${id}-name`}
        name="name"
        label="Name"
        hint="The competitor, account, app or publication."
        maxLength={80}
        required
      />
      <InputField
        id={`${id}-metric`}
        name="metric"
        label="What was measured"
        hint="For example “Fee %”, “Followers”, “Rating”."
        maxLength={60}
        required
      />
      <InputField
        id={`${id}-value`}
        name="value"
        label="Value (optional)"
        inputMode="decimal"
        maxLength={20}
      />
      <TextareaField
        id={`${id}-text`}
        name="text"
        label="Details (optional)"
        maxLength={500}
      />
      <InputField
        id={`${id}-source`}
        name="sourceUrl"
        type="url"
        label="Source link"
        hint="Must start with https://"
        maxLength={500}
        required
      />
      <TextareaField
        id={`${id}-note`}
        name="note"
        label="Note (optional)"
        maxLength={500}
      />
      {error && (
        <Slip dense tone="error" title="Not saved">
          {error}
        </Slip>
      )}
      {saved && (
        <p role="status" className="settings-saved">
          {saved}
        </p>
      )}
      <Button variant="continue" type="submit" disabled={busy} aria-busy={busy}>
        Save observation
      </Button>
    </form>
  );
}

export function AddObservation({ onSaved }: { onSaved: () => void }) {
  return (
    <Card className="settings-section">
      <h2>Add an observation</h2>
      <ObservationForm onSaved={onSaved} />
    </Card>
  );
}

/**
 * Market's reads: every observation, and the chosen series' points, read again after a save or an
 * archive. `archive` is today's call, with no reason (today's page asks none).
 */
export function useMarket() {
  const [entries, setEntries] = useState<MarketEntry[] | null>(null);
  const [chosen, setChosen] = useState('');
  const [series, setSeries] = useState<Point[]>([]);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    void opsFetch<MarketEntry[]>('/v1/ops/market').then((result) =>
      setEntries(result.ok ? result.data : []),
    );
  }, [version]);

  const options = [
    ...new Map(
      (entries ?? [])
        .filter((e) => e.value !== null)
        .map((e) => [seriesKey(e), e] as const),
    ).values(),
  ];
  const current = options.find((e) => seriesKey(e) === chosen) ?? options[0];

  const seriesName = current?.name;
  const seriesMetric = current?.metric;
  useEffect(() => {
    if (!seriesName || !seriesMetric) return;
    const params = new URLSearchParams({
      name: seriesName,
      metric: seriesMetric,
    });
    void opsFetch<Point[]>(`/v1/ops/market/series?${params.toString()}`).then(
      (result) => setSeries(result.ok ? result.data : []),
    );
  }, [seriesName, seriesMetric, version]);

  const archive = async (entryId: string) => {
    await opsFetch(`/v1/ops/market/${entryId}/archive`, {
      method: 'POST',
      body: {},
    });
    setVersion((v) => v + 1);
  };

  const reload = () => setVersion((v) => v + 1);
  return { entries, setChosen, series, options, current, reload, archive };
}
