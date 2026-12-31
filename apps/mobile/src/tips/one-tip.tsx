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
import { useReadOut } from '~/withdraw/parts';
import { useNoteActs, useNoteGone } from './note-acts';
import { ONE_LIST, TIP, TipHead, tipMenu } from './tip-head';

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
  const can = note ? acts.menu(tipId, note) : null;
  const lost = failedStatus === 404 || failedStatus === 400;
  return (
    <Screen
      title={TIP}
      small
      testID="one-tip"
      reads={tip ? [panel] : undefined}
      menu={tipMenu(can)}
    >
      {tip ? (
        <Detail tip={tip} acts={can} refreshFailed={error === 'refresh'} />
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
  acts,
  refreshFailed,
}: {
  tip: MyTipDetail;
  /** What can be done with its note, when there is one. */
  acts: ReturnType<ReturnType<typeof useNoteActs>['menu']> | null;
  refreshFailed: boolean;
}) {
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
  const facts = rows.filter((row) => row.minor === undefined);
  const covered = tip.feeCoveredByTipMe
    ? FEE_WAIVER_RECIPIENT_COPY.tipCovered
    : undefined;
  const kept = money.map((row, i) => (
    <ListRow
      key={row.label}
      title={i === 0 && checking ? 'You’ll keep' : row.label}
      value={<Money minor={row.minor ?? '0'} />}
      strong={i === 0}
    />
  ));
  const gone = tip.messageReported
    ? 'You reported this note. It is hidden, and TipMe is reviewing it.'
    : 'You hid this note.';
  const [wasHidden] = useState(tip.messageHidden);
  useReadOut(tip.messageHidden && !wasHidden ? gone : '');
  return (
    <>
      <TipHead tip={tip} acts={acts} />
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
      {ONE_LIST ? (
        <Section foot={covered ?? copy.tipFineNote ?? undefined}>
          {kept}
          {facts.filter((row) => row.label !== 'When').map(fact)}
        </Section>
      ) : (
        <>
          {kept.length > 0 && <Section foot={covered}>{kept}</Section>}
          <Section foot={copy.tipFineNote ?? undefined}>
            {facts.map(fact)}
          </Section>
        </>
      )}
      <Section>
        <ListRow
          title="Something wrong with this tip?"
          href="/dashboard/help"
        />
      </Section>
    </>
  );
}

const fact = (row: { label: string; value: string }) => (
  <ListRow key={row.label} title={row.label} value={row.value} />
);

const styles = StyleSheet.create({
  alone: { alignSelf: 'center' },
});
