import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert } from 'react-native';
import type { DashboardSummary } from '@tipme/contracts';
import { useCloseAccount } from '@/app/dashboard/settings/sections/data';
import { useRecipient } from '@/components/account/recipient-context';
import { formatNaira } from '@/lib/demo-amount';
import {
  CLOSE_ACCOUNT_WORDS as WORDS,
  closeAccountStage,
  type CloseAccountStage,
} from '@/lib/poster-settings';
import { apiFetch } from '@/lib/session-client';
import { useStoreCharging } from '@/lib/use-store-charging';
import { PRESSED } from '~/account/form';
import { PHONE_STORE } from '~/pro/shop';
import type { FlowPage } from '~/shell/flow';
import { SheetFlow } from '~/shell/sheet-flow';
import { Icon } from '~/ui/icon';
import { ListRow, Section } from '~/ui/list';
import { Alone } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { codePage } from './code-pages';
import { useDownload, usePlacesOn } from './downloads';
import { Moves } from './moves';

/** Your own copy of what TipMe has, and closing the account (the board, batch 22). */
export function DataPage() {
  const places = usePlacesOn();
  const tips = useDownload('/v1/me/exports/tips.csv', 'tipme-tips');
  const work = useDownload('/v1/me/exports/work.csv', 'tipme-work');
  const closing = useClosing();
  const problem = tips.problem || work.problem;
  const main: FlowPage = {
    key: 'data',
    title: 'Your data',
    small: true,
    held: closing.busy,
    body: (
      <Screen testID="data">
        <Moves />
        <Section
          foot={problem || 'Notes stay private and are left out.'}
          bad={problem !== ''}
        >
          {[
            <Copy key="tips" title="Download tips" file={tips} />,
            places && (
              <Copy key="work" title="Download places you work" file={work} />
            ),
          ]}
        </Section>
        <Section foot={closing.problem} bad>
          <ListRow
            title="Close account"
            ink="bad"
            busy={closing.busy}
            end={closing.busy && <ActivityIndicator />}
            onPress={() => void closing.start()}
          />
        </Section>
      </Screen>
    ),
  };
  return (
    <SheetFlow pages={[main, ...closing.pages]} onBack={closing.back} />
  );
}

function Copy({
  title,
  file: { busy, get },
}: {
  title: string;
  file: ReturnType<typeof useDownload>;
}) {
  const t = useTheme();
  return (
    <ListRow
      title={title}
      role="button"
      label={title}
      busy={busy}
      end={
        busy ? (
          <ActivityIndicator />
        ) : (
          <Icon name="down" color={t.link} size={20} />
        )
      }
      onPress={() => void get()}
    />
  );
}

/**
 * Closing it. The balance is read afresh each time and it fails closed: nothing to confirm while the balance
 * is unknown, or with money in it. The phone's own question stands for the word the website has typed; an
 * account with no email to send a code to has no second step, so its word is typed here too.
 */
function useClosing() {
  const router = useRouter();
  const { emailVerified } = useRecipient().profile;
  const [reading, setReading] = useState(false);
  const [stage, setStage] = useState<CloseAccountStage | null>(null);
  const [mistyped, setMistyped] = useState(false);
  // Back from the code's page: that page is gone, and so is what it said.
  const [left, setLeft] = useState(false);
  const { step, code, setCode, error, busy, remove, sendCode } =
    useCloseAccount(WORDS);
  const charging = useStoreCharging(PHONE_STORE);
  const go = () => {
    setLeft(false);
    setMistyped(false);
    void sendCode();
  };
  const ask = () => {
    const cost = [
      'Your page goes offline and you’re signed out everywhere. You can’t undo this.',
      charging,
    ]
      .filter(Boolean)
      .join(' ');
    if (emailVerified)
      Alert.alert('Close your account?', cost, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Close account', style: 'destructive', onPress: go },
      ]);
    else
      Alert.prompt(
        'Close your account?',
        `${cost} ${WORDS.mismatch}`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Close account',
            style: 'destructive',
            onPress: (typed?: string) => {
              if (typed?.trim() === WORDS.word) go();
              else setMistyped(true);
            },
          },
        ],
        'plain-text',
      );
  };
  const start = async () => {
    if (reading || busy) return;
    setReading(true);
    setStage(null);
    setMistyped(false);
    setLeft(true);
    const read = await apiFetch<DashboardSummary>('/v1/me/dashboard');
    setReading(false);
    const next = closeAccountStage(read.ok ? read.data : 'failed');
    setStage(next);
    if (next.kind === 'form') ask();
  };
  const coding = step === 'code' && !left;
  const pages: FlowPage[] = [];
  if (stage?.kind === 'withdraw')
    pages.push({
      key: 'close',
      title: 'Close account',
      small: true,
      body: (
        <Screen
          foot={
            <>
              <Button
                label="Withdraw"
                kind="purple"
                full
                // In this sheet's place: one never stands on another.
                onPress={() => router.replace('/dashboard/withdraw')}
              />
              <Button
                label="Pause my page instead"
                kind="plain"
                full
                href="/dashboard/page"
              />
            </>
          }
        >
          <Alone
            top
            icon="bank"
            title={`Withdraw ${formatNaira(String(stage.minor))} first`}
            body="You can’t close an account with money in it."
          />
        </Screen>
      ),
    });
  if (coding)
    pages.push(
      codePage({
        key: 'close-code',
        title: 'Check your email',
        label: '6-digit code',
        lead: WORDS.codeNote,
        value: code,
        onChange: setCode,
        onFull: () => void remove(PRESSED),
        problem: error,
        busy,
        onAgain: () => void sendCode(),
      }),
    );
  return {
    start,
    pages,
    busy: reading || (busy && !coding),
    back: () => {
      setStage(null);
      setLeft(true);
      setCode('');
    },
    problem: coding
      ? undefined
      : mistyped
        ? WORDS.mismatch
        : stage?.kind === 'failed'
          ? 'We couldn’t check your balance. Please try again.'
          : stage?.kind === 'waiting'
            ? WORDS.refusals.HAS_BALANCE
            : (stage && !reading && step === 'word' && error) || undefined,
  };
}
