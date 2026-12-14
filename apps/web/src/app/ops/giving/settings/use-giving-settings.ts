'use client';
import { useCallback, useEffect, useState } from 'react';
import type {
  OpsGivingDefaultRoute,
  OpsGivingSettings,
} from '@tipme/contracts';
import {
  defaultRouteCheck,
  givingSettingsCheck,
} from '@/lib/giving/ops-giving-checks';
import {
  changeDefaultRoute,
  loadDefaultRoute,
} from '@/lib/giving/giving-route-api';
import { changeSettings, loadSettings } from '@/lib/giving/ops-api';
import { refusalWords } from '@/lib/ops-answers';

// Giving's settings and the default route (Task 16, P2-2), lifted unchanged out of today's page
// and card so they and the poster (plan 2026-12-14-ops-poster-giving) share one path: the reads,
// today's checks (givingSettingsCheck, defaultRouteCheck), the requests and their words.

/** Who saved a settings row, as today's history says it ("staff …a1b2c3", or nothing). */
export const settingsWho = (id: string | null) =>
  id ? `staff …${id.slice(-6)}` : '';

/** Giving Pro's grace and the largest gift: in force at once, with a fresh code and a reason. */
export function useGivingSettings() {
  const [state, setState] = useState<OpsGivingSettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  // A new form after each save, so its fields show the values now in force.
  const [round, setRound] = useState(0);
  const load = useCallback(async () => {
    const result = await loadSettings();
    setFailed(!result.ok);
    if (result.ok) setState(result.data);
  }, []);
  useEffect(() => {
    void loadSettings().then((result) => {
      setFailed(!result.ok);
      if (result.ok) setState(result.data);
    });
  }, []);

  /** Saves; true once the server has it. The checks run here, so nothing goes unchecked. */
  const send = async (values: {
    graceDays: string;
    maxGift: string;
    reason: string;
  }): Promise<boolean> => {
    setSaved(false);
    if (!state) return false;
    const checked = givingSettingsCheck(values, state);
    if ('error' in checked) {
      setError(checked.error);
      return false;
    }
    setBusy(true);
    setError('');
    const result = await changeSettings(checked.body);
    setBusy(false);
    if (!result.ok) {
      setError(
        result.code === 'VALIDATION_FAILED'
          ? 'Nothing changed. Check each value against its limits.'
          : refusalWords(result),
      );
      return false;
    }
    setState(result.data);
    setRound((n) => n + 1);
    setSaved(true);
    return true;
  };

  return { state, failed, load, error, setError, busy, saved, round, send };
}

export type Route = 'direct' | 'collect';

export const ROUTES: { value: Route; label: string; hint: string }[] = [
  {
    value: 'collect',
    label: 'You collect',
    hint: 'TipMe collects the gifts and pays them out to the organisation.',
  },
  {
    value: 'direct',
    label: 'Direct',
    hint: 'Gifts go into the organisation’s own account with the payment partner.',
  },
];
export const routeWords = (route: Route) =>
  ROUTES.find((r) => r.value === route)?.label ?? route;

/** The route a new organisation starts on: `giving.route`, a fresh code and a reason, at once. */
export function useDefaultRoute() {
  const [state, setState] = useState<OpsGivingDefaultRoute | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [round, setRound] = useState(0);
  const load = useCallback(async () => {
    const result = await loadDefaultRoute();
    setFailed(!result.ok);
    if (result.ok) setState(result.data);
  }, []);
  useEffect(() => {
    void loadDefaultRoute().then((result) => {
      setFailed(!result.ok);
      if (result.ok) setState(result.data);
    });
  }, []);

  /** Saves the chosen route; true once the server has it. */
  const send = async (selected: Route, reason: string): Promise<boolean> => {
    setSaved(false);
    if (!state) return false;
    const checked = defaultRouteCheck(selected, state.route, reason);
    if ('error' in checked) {
      setError(checked.error);
      return false;
    }
    setBusy(true);
    setError('');
    const result = await changeDefaultRoute(checked.body);
    setBusy(false);
    if (!result.ok) {
      setError(
        result.code === 'VALIDATION_FAILED'
          ? 'Nothing changed. Check the reason.'
          : refusalWords(result),
      );
      return false;
    }
    setState(result.data);
    setRound((n) => n + 1);
    setSaved(true);
    return true;
  };

  return { state, failed, load, error, setError, busy, saved, round, send };
}
