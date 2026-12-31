import { useCallback, useState } from 'react';
import type { ApiKeyMode, RequestLogPage } from '@tipme/contracts';
import { developerApi } from '@/lib/developers/developer-api';
import {
  requestLogPath,
  type LogFilters,
} from '@/lib/developers/developer-words';
import { useRead } from './parts';

export const EVERY: LogFilters = {
  key: '',
  status: '',
  route: '',
  window: '7d',
  requestId: '',
};
export const ANSWERS = [
  { id: '', label: 'All' },
  { id: '2xx', label: 'Worked' },
  { id: '4xx', label: 'Refused' },
  { id: '5xx', label: 'TipMe errors' },
];
export const REQUEST_ID = /^req_[0-9A-Za-z]{24}$/;
export const WRONG_ID =
  'A request id starts with req_, then 24 letters and numbers.';

/** The log without its drawing: what is asked for, a request id checked before it is, and older calls. */
export function useLog(mode: ApiKeyMode) {
  const [filters, setFilters] = useState(EVERY);
  const [typed, setTyped] = useState('');
  const [checked, setChecked] = useState(false);
  const [more, setMore] = useState<'' | 'busy' | 'failed'>('');
  const summary = useRead(
    useCallback(() => developerApi.summary(mode), [mode]),
  );
  const keys = useRead(useCallback(() => developerApi.keys(mode), [mode]));
  const page = useRead(
    useCallback(
      () => developerApi.requests(requestLogPath(mode, filters, null)),
      [mode, filters],
    ),
  );
  const change = (patch: Partial<LogFilters>) => {
    setMore('');
    setFilters((was) => ({ ...was, ...patch }));
  };
  const asked = typed.trim();
  const badId = asked !== '' && !REQUEST_ID.test(asked);
  return {
    filters,
    change,
    typed,
    wrongId: checked && badId ? WRONG_ID : '',
    type: (text: string) => {
      setTyped(text);
      setChecked(false);
      if (text === '' && filters.requestId) change({ requestId: '' });
    },
    /** What was typed is asked for, if it is a request id. */
    find: () => {
      setChecked(true);
      if (!badId && asked !== filters.requestId) change({ requestId: asked });
    },
    clear: () => {
      setTyped('');
      setMore('');
      setFilters(EVERY);
    },
    summary,
    keys: keys.value.kind === 'ok' ? keys.value.data : [],
    page,
    more,
    older: async (shown: RequestLogPage) => {
      if (more === 'busy') return;
      setMore('busy');
      const result = await developerApi.requests(
        requestLogPath(mode, filters, shown.nextCursor),
      );
      if (!result.ok) return setMore('failed');
      setMore('');
      page.set({
        requests: [...shown.requests, ...result.data.requests],
        nextCursor: result.data.nextCursor,
      });
    },
  };
}
