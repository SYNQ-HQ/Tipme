import { useEffect, useState } from 'react';
import { StyleSheet } from 'react-native';
import type { DashboardSummary } from '@tipme/contracts';
import { useCloseAccount } from '@/app/dashboard/settings/sections/data';
import { loadBusinessRoles } from '@/lib/business/roles-api';
import {
  CLOSE_ACCOUNT_WORDS,
  closeAccountStage,
  type CloseAccountMoney,
} from '@/lib/poster-settings';
import { apiDownload, apiFetch } from '@/lib/session-client';
import { useStoreCharging } from '@/lib/use-store-charging';
import { PRESSED } from '~/account/form';
import { PHONE_STORE } from '~/pro/shop';
import { Field } from '~/ui/field';
import { Money } from '~/ui/money';
import { Bones, Columns, Panel, Problem, Slip, Stack } from '~/ui/parts';
import { Button, Press, TextButton } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { RADIUS, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { DigitsField } from '~/withdraw/digits-field';
import type { Job } from './about-sheet';
import { Acts, Fresh, Lead, Soft } from './parts';

/** Your own copy of what TipMe has, and closing the account. */
export function SettingsData() {
  const t = useTheme();
  const [closing, setClosing] = useState(false);
  const [works, setWorks] = useState(false);
  useEffect(() => {
    let current = true;
    // Only while businesses are on (the read answers null when they are off).
    void loadBusinessRoles().then((roles) => {
      if (current) setWorks(roles !== null);
    });
    return () => {
      current = false;
    };
  }, []);
  return (
    <>
      <Columns>
        <Stack>
          <Download
            title="Your tips"
            words="Date, name, amount, fee, what you kept, and the end of the reference. Notes stay private and are left out."
            path="/v1/me/exports/tips.csv"
            file="tipme-tips"
          />
          {works && (
            <Download
              title="Where you work"
              words="Every business your page joined, what you chose to show, and when you joined and left."
              path="/v1/me/exports/work.csv"
              file="tipme-work"
            />
          )}
        </Stack>
        <Panel title="Close your account">
          <Soft>
            Withdraw your balance first. Closing removes your page and your
            details. To stop tips for a while, turn your page off in My page.
          </Soft>
          <TextButton
            label="Go to My page"
            color={t.sheetLink}
            href="/dashboard/settings/page"
          />
          <Acts>
            <Press
              accessibilityLabel="Close my account"
              onPress={() => setClosing(true)}
              style={[styles.danger, { backgroundColor: t.sheetTile }]}
            >
              <Txt
                kind="button"
                color={t.look === 'dark' ? '#ffb4ad' : '#a01c14'}
              >
                Close my account
              </Txt>
            </Press>
          </Acts>
        </Panel>
      </Columns>
      <Fresh open={closing}>
        <Close open={closing} onClose={() => setClosing(false)} />
      </Fresh>
    </>
  );
}

/** The file goes to the phone's share sheet, to keep or send: nothing here says where it went. */
function Download({
  title,
  words,
  path,
  file,
}: {
  title: string;
  words: string;
  path: string;
  file: string;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const get = async () => {
    if (busy) return;
    setBusy(true);
    setProblem('');
    const day = new Date().toISOString().slice(0, 10);
    const result = await apiDownload(path, `${file}-${day}.csv`);
    setBusy(false);
    if (!result.ok)
      setProblem('We couldn’t prepare the file. Please try again.');
  };
  return (
    <Panel title={title}>
      <Soft>{words}</Soft>
      <Problem>{problem}</Problem>
      <Acts>
        <Button
          label={busy ? 'Preparing your file…' : 'Download'}
          hint={title}
          kind="quiet"
          full
          busy={busy}
          onPress={() => void get()}
        />
      </Acts>
    </Panel>
  );
}

/**
 * Closing the account: the balance first, read afresh each time. It fails closed: no form while the
 * balance is unknown, or with money in it.
 */
function Close({ open, onClose }: Job) {
  const words = CLOSE_ACCOUNT_WORDS;
  const [read, setRead] = useState<'reading' | 'failed' | CloseAccountMoney>(
    'reading',
  );
  const [round, setRound] = useState(0);
  const {
    confirm,
    setConfirm,
    step,
    code,
    setCode,
    codeInput,
    error,
    note,
    busy,
    remove,
    sendCode,
  } = useCloseAccount(words);
  const charging = useStoreCharging(PHONE_STORE);
  useEffect(() => {
    let current = true;
    void apiFetch<DashboardSummary>('/v1/me/dashboard').then((result) => {
      if (current) setRead(result.ok ? result.data : 'failed');
    });
    return () => {
      current = false;
    };
  }, [round]);
  const stage = closeAccountStage(read);
  const submit = () => void remove(PRESSED);
  return (
    <Sheet
      open={open}
      title={
        stage.kind === 'withdraw'
          ? 'Withdraw your money first'
          : stage.kind === 'waiting'
            ? 'Some money is still settling'
            : 'Close your account?'
      }
      busy={busy}
      onClose={onClose}
      testID="close-sheet"
    >
      {stage.kind === 'withdraw' ? (
        <>
          <Lead>
            <Money minor={stage.minor} />
          </Lead>
          <Soft>You can’t close an account with money in it.</Soft>
          <Acts>
            <Button
              label="Go to Withdraw"
              full
              href="/dashboard/withdraw"
              onPress={onClose}
            />
          </Acts>
        </>
      ) : stage.kind === 'waiting' ? (
        <>
          <Soft>{words.refusals.HAS_BALANCE}</Soft>
          <Acts>
            <Button label="OK" full onPress={onClose} />
          </Acts>
        </>
      ) : stage.kind === 'reading' ? (
        <>
          <Soft>Checking your balance…</Soft>
          <Bones on="sheet" heights={[56]} label="Checking your balance" />
        </>
      ) : stage.kind === 'failed' ? (
        <>
          <Soft>We couldn’t check your balance. Please try again.</Soft>
          <Acts>
            <Button
              label="Try again"
              full
              onPress={() => {
                setRead('reading');
                setRound((n) => n + 1);
              }}
            />
          </Acts>
        </>
      ) : (
        <>
          <Soft>{step === 'word' ? words.body : words.codeNote}</Soft>
          {step === 'word' ? (
            <>
              {charging && <Slip>{charging}</Slip>}
              <Field
                label={words.label}
                autoComplete="off"
                autoCorrect={false}
                autoCapitalize="characters"
                value={confirm}
                onChangeText={setConfirm}
                problem={error}
              />
            </>
          ) : (
            <DigitsField
              ref={codeInput}
              label="6-digit code"
              length={6}
              value={code}
              onChange={setCode}
              onSubmit={submit}
              problem={error}
            />
          )}
          <Acts>
            <Button label={words.submit} full busy={busy} onPress={submit} />
            {step === 'code' && (
              <Button
                label="Send a new code"
                kind="quiet"
                full
                disabled={busy}
                onPress={() => void sendCode()}
              />
            )}
            <Button
              label="Keep my account"
              kind="quiet"
              full
              disabled={busy}
              onPress={onClose}
            />
          </Acts>
          {note !== '' && <Soft>{note}</Soft>}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  danger: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 54,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: RADIUS.full,
  },
});
