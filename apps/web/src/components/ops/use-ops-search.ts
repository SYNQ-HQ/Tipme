'use client';
import { useState, type FormEvent } from 'react';
import type { OpsSearchResult } from '@tipme/contracts';
import { opsFetch } from '@/lib/ops-staff-api';

// Admin search's read (PR-013), shared by today's page (app/ops/search) and the poster one (plan
// 2026-12-14-ops-poster-now): the same 2-character rule, the same call, the same words.

export function useOpsSearch() {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<OpsSearchResult | null>(null);
  // What the shown result was searched for (the poster's card names it).
  const [searched, setSearched] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const find = async (event: FormEvent) => {
    event.preventDefault();
    const q = query.trim();
    if (q.length < 2) {
      setError('Type at least 2 characters.');
      return;
    }
    setBusy(true);
    setError('');
    const response = await opsFetch<OpsSearchResult>(
      `/v1/ops/search?q=${encodeURIComponent(q)}`,
    );
    setBusy(false);
    if (response.ok) {
      setResult(response.data);
      setSearched(q);
    } else setError('We couldn’t search. Please try again.');
  };

  const total = result
    ? result.pages.length +
      result.tips.length +
      result.payouts.length +
      result.ledgerTransactions.length
    : 0;

  return { query, setQuery, result, searched, error, busy, find, total };
}
