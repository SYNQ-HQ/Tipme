import { useCallback, useRef, useState } from 'react';
import type { AppEarningsView, AppEarningsWithdrawal } from '@tipme/contracts';
import {
  appWithdrawFigures,
  appWithdrawRefusal,
} from '@/lib/developers/app-earnings-words';
import {
  APP_WITHDRAW_UNSURE,
  appWithdrawAmountChosen,
  appWithdrawAnswered,
  appWithdrawKey,
} from '@/lib/developers/app-withdraw-try';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { groupDigits } from '@/lib/redesign-withdraw';
import { apiDownload } from '@/lib/session-client';
import { isPinRefusal } from '@/lib/withdraw-state';
import { useRead } from './parts';

export const OWES_BACK =
  'You can withdraw again once new fees cover what’s owed back.';

export type AppSend =
  | { kind: 'blocked' }
  | { kind: 'sent' }
  | { kind: 'refused'; message: string }
  /** The PIN was refused: nothing was recorded, and the same request can be tried again. */
  | { kind: 'pin'; code: string; triesLeft?: number };

/**
 * What an app earned, on its way to the person's bank, without its drawing: how much, one request at a time,
 * and the same key again after an answer that never came.
 */
export function useAppWithdraw({
  clientId,
  view,
  reload,
}: {
  clientId: string;
  view: AppEarningsView;
  /** What is left is read again. */
  reload: () => Promise<void>;
}) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<AppEarningsWithdrawal | null>(null);
  const sending = useRef(false);
  const figures = appWithdrawFigures(typed, view);
  return {
    typed,
    figures,
    busy,
    sent,
    choose: useCallback(
      (value: string) => {
        appWithdrawAmountChosen(clientId);
        setTyped(groupDigits(value));
      },
      [clientId],
    ),
    send: async (pin?: string): Promise<AppSend> => {
      if (
        sending.current ||
        figures.amountMinor === null ||
        figures.arrivesMinor === null
      )
        return { kind: 'blocked' };
      sending.current = true;
      setBusy(true);
      const result = await developerAppsApi.withdrawEarnings(
        clientId,
        figures.amountMinor,
        appWithdrawKey(clientId),
        pin,
      );
      sending.current = false;
      setBusy(false);
      const answer = appWithdrawAnswered(clientId, result);
      if (result.ok) {
        setSent(result.data);
        void reload();
        return { kind: 'sent' };
      }
      if (isPinRefusal(result.code))
        return { kind: 'pin', code: result.code, triesLeft: result.triesLeft };
      void reload();
      if (answer === 'unsure')
        return { kind: 'refused', message: APP_WITHDRAW_UNSURE };
      const words = appWithdrawRefusal(result.code);
      return {
        kind: 'refused',
        message: words === 'below' ? OWES_BACK : words,
      };
    },
  };
}

/** Every fee the app earned, tip by tip, and all of them as a file. */
export function useEveryFee(clientId: string) {
  const { value, reload, set } = useRead(
    useCallback(
      () => developerAppsApi.earningsFees(clientId, null),
      [clientId],
    ),
  );
  const [more, setMore] = useState<'' | 'busy' | 'failed'>('');
  const [file, setFile] = useState<'' | 'busy' | 'failed'>('');
  return {
    value,
    reload,
    more,
    older: async () => {
      if (more === 'busy' || value.kind !== 'ok') return;
      const { lines, nextCursor } = value.data;
      setMore('busy');
      const result = await developerAppsApi.earningsFees(clientId, nextCursor);
      if (!result.ok) return setMore('failed');
      setMore('');
      set({
        lines: [...lines, ...result.data.lines],
        nextCursor: result.data.nextCursor,
      });
    },
    file,
    download: async () => {
      if (file === 'busy') return;
      setFile('busy');
      const result = await apiDownload(
        `/v1/me/developer/apps/${encodeURIComponent(clientId)}/earnings/fees.csv`,
        `tipme-app-fees-${new Date().toISOString().slice(0, 10)}.csv`,
      );
      setFile(result.ok ? '' : 'failed');
    },
  };
}
