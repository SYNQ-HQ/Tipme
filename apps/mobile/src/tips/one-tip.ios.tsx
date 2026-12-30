import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import type { MyTipDetail } from '@tipme/contracts';
import { FEE_WAIVER_RECIPIENT_COPY } from '@tipme/contracts/copy';
import { PROCESSING_INCLUDED_FEE_VERSIONS } from '@tipme/domain';
import { usePanel } from '@/components/dashboard/use-panel';
import { usePaymentMode } from '@/components/payment-mode-context';
import { feeLine, followsCurrentRule } from '@/lib/fee-line';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { noteWhen } from '@/lib/poster-home';
import { appReversalSlip, sheetRows } from '@/lib/poster-tip-sheet';
import { tipSteps } from '@/lib/redesign-tips';
import { ListRow, Section } from '~/ui/list';
import { Money } from '~/ui/money';
import { Alone, LoadFailed, Notice, RowBones, Steps } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { FONT, Txt } from '~/ui/type';
import { useReadOut } from '~/withdraw/parts';
import { useNoteActs, useNoteGone } from './note-acts';

/** What happened, by where the money stands. */
const SENT: Record<MyTipDetail['state'], string> = {
  paid: 'tipped you',
  confirming: 'is tipping you',
  failed: 'tried to tip you',
  cancelled: 'started to tip you',
};

/** One tip, on a page of the tab it was opened in. Never names the payment partner. */
export function OneTip({ tipId }: { tipId: string }) {
  const router = useRouter();
  const acts = useNoteActs();
  const panel = usePanel<MyTipDetail>(
    `/v1/me/tips/${encodeURIComponent(tipId)}`,
    { live: ['tips.changed'] },
  );
  const { data: tip, error, failedStatus, reload } = panel;
  useNoteGone((gone) => {
    if (gone === tipId) void reload();
  });
  const note = tip?.messageHidden ? null : (tip?.message ?? null);
  const lost = failedStatus === 404 || failedStatus === 400;
  return (
    <Screen
      title="One tip"
      small
      testID="one-tip"
      reads={tip ? [panel] : undefined}
      menu={
        note
          ? { label: 'More', icon: 'more', groups: acts.menu(tipId, note) }
          : null
      }
    >
      {tip ? (
        <Detail tip={tip} refreshFailed={error === 'refresh'} />
      ) : error !== 'load' ? (
        <Section>
          <RowBones rows={4} label="Loading this tip" />
        </Section>
      ) : lost ? (
        <Alone
          icon="search"
          title="We couldn’t find that tip"
          body="The link may be old, or the tip belongs to another account."
        >
          <Button
            label="See all tips"
            style={styles.alone}
            onPress={() =>
              router.canGoBack()
                ? router.back()
                : router.replace('/dashboard/tips' as never)
            }
          />
        </Alone>
      ) : (
        <LoadFailed onRetry={reload} />
      )}
    </Screen>
  );
}

function Detail({
  tip,
  refreshFailed,
}: {
  tip: MyTipDetail;
  refreshFailed: boolean;
}) {
  const t = useTheme();
  const copy = paymentModeCopy(usePaymentMode());
  const fee = feeLine(
    tip.platformFeeMinor,
    tip.providerFeeMinor,
    tip.grossMinor,
    followsCurrentRule(tip.feePolicyVersion, PROCESSING_INCLUDED_FEE_VERSIONS),
  );
  const reversal = appReversalSlip(tip, fee);
  const steps = tipSteps(tip.state, reversal !== null);
  const checking = tip.state === 'confirming';
  const rows = sheetRows(tip, fee);
  // What is kept and the fee are facts of a tip that was paid, or may still be.
  const money =
    tip.state === 'paid' || checking
      ? rows.filter((row) => row.minor !== undefined)
      : [];
  const gone = tip.messageReported
    ? 'You reported this note. It is hidden, and TipMe is reviewing it.'
    : 'You hid this note.';
  const [wasHidden] = useState(tip.messageHidden);
  useReadOut(tip.messageHidden && !wasHidden ? gone : '');
  return (
    <>
      {!tip.messageHidden && tip.message && (
        <Txt kind="note" color={t.ink} style={styles.note}>
          {tip.message}
        </Txt>
      )}
      <Txt color={t.cardQuiet} style={styles.who}>
        <Txt weight={600} color={t.ink}>
          {tip.supporterLabel ?? 'Anonymous'}
        </Txt>{' '}
        {SENT[tip.state]} <Money minor={tip.grossMinor} />
      </Txt>
      {refreshFailed && (
        <Notice quiet icon="info" body="This tip didn’t refresh." />
      )}
      {tip.messageHidden && <Notice quiet icon="eyeOff" body={gone} />}
      {reversal && <Notice title={reversal.title} body={reversal.say} />}
      {steps.length > 0 && (
        <Section>
          <Steps
            steps={steps.map((step, i) =>
              i === 0 ? { ...step, small: noteWhen(tip.at, new Date()) } : step,
            )}
          />
        </Section>
      )}
      {money.length > 0 && (
        <Section
          foot={
            tip.feeCoveredByTipMe
              ? FEE_WAIVER_RECIPIENT_COPY.tipCovered
              : undefined
          }
        >
          {money.map((row, i) => (
            <ListRow
              key={row.label}
              title={i === 0 && checking ? 'You’ll keep' : row.label}
              value={<Money minor={row.minor ?? '0'} />}
              strong={i === 0}
            />
          ))}
        </Section>
      )}
      <Section foot={copy.tipFineNote ?? undefined}>
        {rows
          .filter((row) => row.minor === undefined)
          .map((row) => (
            <ListRow key={row.label} title={row.label} value={row.value} />
          ))}
      </Section>
      <Section>
        <ListRow
          title="Something wrong with this tip?"
          href="/dashboard/help"
        />
      </Section>
    </>
  );
}

const styles = StyleSheet.create({
  note: {
    fontFamily: FONT[600],
    letterSpacing: -0.78,
    marginHorizontal: 4,
    marginBottom: 4,
  },
  who: { marginHorizontal: 4, marginBottom: 10 },
  alone: { alignSelf: 'center' },
});
