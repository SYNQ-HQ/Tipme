import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  SHARE_OPTIONS_BPS,
  type MySharedTips,
  type ShareAgreementView,
  type ShareBps,
} from '@tipme/contracts';
import {
  acceptShare,
  counterShare,
  declineShare,
  shareDate,
  shareProblem,
} from '@/lib/business/shares-api';
import { shareLines } from '@/lib/redesign-work';
import { Legend, Points } from '~/business/parts';
import { Flow, SheetActs, Step, useRun } from '~/business/sheets';
import { Money } from '~/ui/money';
import { Choices, Panel, Problem } from '~/ui/parts';
import { Button } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Quiet } from '~/withdraw/parts';

type Answer = { ok: true } | { ok: false; code: string };

/** The business asks for a share of the tips there. Nothing changes unless the person says yes. */
export function ShareProposal({
  view,
  onChanged,
}: {
  view: ShareAgreementView;
  onChanged: () => void;
}) {
  const { busy, problem, go } = useRun();
  const [suggesting, setSuggesting] = useState(false);
  const starts = shareDate(view.startsOn);
  if (view.proposedBy === 'member')
    return (
      <Panel title={`You suggested keeping ${view.youKeepPercent}%`}>
        <Quiet>
          {`It would start on ${starts}. Waiting for ${view.businessName}.`}
        </Quiet>
      </Panel>
    );
  const run = (step: () => Promise<Answer>, done: string) =>
    go(async () => {
      const result = await step();
      if (!result.ok) return shareProblem(result.code);
      setSuggesting(false);
      say(done);
      onChanged();
    });
  return (
    <Panel
      testID="work-share-ask"
      title={`${view.businessName} asks to keep ${100 - view.youKeepPercent}% of your tips there`}
    >
      <Quiet>
        {`From ${starts} you would keep ${view.youKeepPercent}% of what you receive there, after TipMe’s fee. If you decline, nothing changes and they aren’t told.`}
      </Quiet>
      <Problem>{suggesting ? '' : problem}</Problem>
      <View style={styles.acts}>
        <Button
          full
          kind="purple"
          label="Accept"
          busy={busy}
          onPress={() =>
            void run(
              () => acceptShare(view.agreementId),
              `Accepted. It starts on ${starts}`,
            )
          }
        />
        <Button
          full
          kind="quiet"
          label="Decline"
          disabled={busy}
          onPress={() =>
            void run(
              () => declineShare(view.agreementId),
              'Declined. Nothing changes',
            )
          }
        />
        <Button
          full
          kind="quiet"
          label="Suggest another split"
          disabled={busy}
          onPress={() => setSuggesting(true)}
        />
      </View>
      <Flow
        onClose={() => setSuggesting(false)}
        step={
          suggesting && (
            <Suggest
              view={view}
              busy={busy}
              problem={problem}
              onSend={(bps) =>
                void run(
                  () => counterShare(view.agreementId, bps),
                  'Sent. Nothing changes until they answer.',
                )
              }
            />
          )
        }
      />
    </Panel>
  );
}

function Suggest({
  view,
  busy,
  problem,
  onSend,
}: {
  view: ShareAgreementView;
  busy: boolean;
  problem: string;
  onSend: (bps: ShareBps) => void;
}) {
  // Every split but the one they asked for.
  const splits = SHARE_OPTIONS_BPS.filter(
    (bps) => bps !== (100 - view.youKeepPercent) * 100,
  );
  const [bps, setBps] = useState<ShareBps>(splits[0]!);
  return (
    <Step title="Suggest another split" busy={busy}>
      <Legend>You keep, they keep</Legend>
      <Choices
        label="You keep, they keep"
        options={splits.map((option) => ({
          id: String(option),
          label: `${100 - option / 100}%, ${option / 100}%`,
        }))}
        value={String(bps)}
        onChange={(id) => {
          const next = splits.find((option) => String(option) === id);
          if (next !== undefined && !busy) setBps(next);
        }}
      />
      <Problem>{problem}</Problem>
      <SheetActs
        main={`Send to ${view.businessName}`}
        busy={busy}
        onMain={() => onSend(bps)}
      />
    </Step>
  );
}

/** What is agreed at this place, what was shared, and how a share works. */
export function ShareStep({
  agreed,
  shared,
}: {
  agreed: readonly ShareAgreementView[];
  shared: MySharedTips | null;
}) {
  const t = useTheme();
  return (
    <Step title="Share of tips">
      {shareLines(agreed, shareDate).map((line) => (
        <Txt key={line} kind="card" color={t.sheetInk} style={styles.line}>
          {line}
        </Txt>
      ))}
      {shared && BigInt(shared.totalMinor) > 0n && (
        <Quiet>
          You shared <Money minor={shared.monthMinor} />
          {` this month, from ${shared.monthTips} ${shared.monthTips === 1 ? 'tip' : 'tips'}. `}
          <Money minor={shared.totalMinor} /> in all. If a tip is refunded, its
          share comes back to you.
        </Quiet>
      )}
      <Points
        color={t.sheetQuiet}
        points={[
          'A share only starts if you accept it.',
          'It’s taken after TipMe’s fee.',
          'Tips on your own page are never shared.',
        ]}
      />
    </Step>
  );
}

const styles = StyleSheet.create({
  acts: { gap: 8, marginTop: 16 },
  line: { marginTop: 4 },
});
