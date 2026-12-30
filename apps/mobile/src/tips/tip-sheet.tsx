import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { MyTipDetail } from '@tipme/contracts';
import { FEE_WAIVER_RECIPIENT_COPY } from '@tipme/contracts/copy';
import { PROCESSING_INCLUDED_FEE_VERSIONS } from '@tipme/domain';
import { usePanel } from '@/components/dashboard/use-panel';
import { usePaymentMode } from '@/components/payment-mode-context';
import { feeLine, followsCurrentRule } from '@/lib/fee-line';
import { paymentModeCopy } from '@/lib/payment-mode-copy';
import { noteWhen } from '@/lib/poster-home';
import { appReversalSlip, sheetRows } from '@/lib/poster-tip-sheet';
import { tipSteps, tipTag } from '@/lib/redesign-tips';
import { apiFetch } from '@/lib/session-client';
import { Money } from '~/ui/money';
import { Bones, Choices, Problem, Slip, Steps, Tag } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { BRAND } from '~/ui/theme';
import { Txt } from '~/ui/type';
import {
  Acts,
  GoButton,
  LeaveSheet,
  Pairs,
  Quiet,
  useNairaWords,
  useReadOut,
} from '~/withdraw/parts';

/** What the sheet is asking. */
type Ask = 'tip' | 'hide' | 'report';
const REASONS = [
  { id: 'abusive', label: 'Abusive or threatening' },
  { id: 'spam', label: 'Spam or advertising' },
  { id: 'other', label: 'Something else' },
] as const;
type Reason = (typeof REASONS)[number]['id'];

/** One tip over what is open. `tipId` null: closed. `onChanged`: its note was hidden or reported. */
export function TipSheet({
  tipId,
  onClose,
  onChanged,
}: {
  tipId: string | null;
  onClose: () => void;
  onChanged?: (tipId: string) => void;
}) {
  // The tip stays drawn while its sheet slides away, and each opening starts afresh.
  const [shown, setShown] = useState<{ id: string; n: number } | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  if (tipId !== null && (!wasOpen || tipId !== shown?.id)) {
    setWasOpen(true);
    setShown({ id: tipId, n: (shown?.n ?? 0) + 1 });
  } else if (tipId === null && wasOpen) setWasOpen(false);
  return (
    shown && (
      <OneTip
        key={shown.n}
        tipId={shown.id}
        open={tipId !== null}
        onClose={onClose}
        onChanged={onChanged}
      />
    )
  );
}

/**
 * Who sent it and how much, their note, the figures, how far the money got, and what can be done with the
 * note. Hiding asks first: a hidden note can't be brought back yet. Never names the payment partner.
 */
function OneTip({
  tipId,
  open,
  onClose,
  onChanged,
}: {
  tipId: string;
  open: boolean;
  onClose: () => void;
  onChanged?: (tipId: string) => void;
}) {
  const naira = useNairaWords();
  const path = `/v1/me/tips/${encodeURIComponent(tipId)}`;
  const {
    data: tip,
    error,
    failedStatus,
    reload,
  } = usePanel<MyTipDetail>(path, { live: ['tips.changed'] });
  const [view, setView] = useState<Ask>('tip');
  const [reason, setReason] = useState<Reason>('abusive');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const go = (next: Ask) => {
    setFailed(false);
    setView(next);
  };
  const act = async (action: 'hide' | 'report', body: object) => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const result = await apiFetch(`${path}/message/${action}`, {
      method: 'POST',
      body,
    });
    if (result.ok) {
      await reload();
      onChanged?.(tipId);
      setView('tip');
    } else setFailed(true);
    setBusy(false);
  };
  const notDone = failed && (
    <Problem>That didn’t work. Please try again.</Problem>
  );

  let title = 'One tip';
  let body: ReactNode = (
    <Bones on="sheet" label="Loading this tip" heights={[90, 44, 44, 44, 44]} />
  );
  if (
    !tip &&
    error === 'load' &&
    (failedStatus === 404 || failedStatus === 400)
  ) {
    title = 'We couldn’t find that tip';
    body = (
      <>
        <Quiet>
          The link may be old, or the tip belongs to another account.
        </Quiet>
        <Acts>
          <Button full label="See all tips" onPress={onClose} />
        </Acts>
      </>
    );
  } else if (!tip && error === 'load') {
    title = 'That didn’t load.';
    body = (
      <>
        <Quiet>Check your connection and try again.</Quiet>
        <Acts>
          <Button full label="Try again" onPress={() => void reload()} />
        </Acts>
      </>
    );
  } else if (tip && view === 'hide') {
    title = 'Hide this note?';
    body = (
      <>
        <Quiet>
          It disappears from your dashboard. You can’t bring it back yet.
        </Quiet>
        {notDone}
        <Acts>
          <Button
            full
            label="Hide it"
            busy={busy}
            onPress={() => void act('hide', {})}
          />
          <Button
            full
            kind="quiet"
            label="Keep it"
            disabled={busy}
            onPress={() => go('tip')}
          />
        </Acts>
      </>
    );
  } else if (tip && view === 'report') {
    title = 'What’s wrong with it?';
    body = (
      <>
        <Choices
          label="What’s wrong with it?"
          options={REASONS.map((one) => ({ ...one, disabled: busy }))}
          value={reason}
          onChange={setReason}
        />
        <Quiet>
          It disappears from your dashboard, and TipMe reviews it privately.
        </Quiet>
        {notDone}
        <Acts>
          <Button
            full
            label="Report it"
            busy={busy}
            onPress={() => void act('report', { reason })}
          />
          <Button
            full
            kind="quiet"
            label="Go back"
            disabled={busy}
            onPress={() => go('tip')}
          />
        </Acts>
      </>
    );
  } else if (tip) {
    const amount = naira(tip.grossMinor);
    title = `${tip.supporterLabel ?? 'Anonymous'} tipped you${amount ? ` ${amount}` : ''}`;
    body = <Detail tip={tip} onView={go} />;
  }
  // The sheet stays, and what it asks changes: its new name is read out.
  useReadOut(view === 'tip' ? '' : title);

  return (
    <LeaveSheet value={onClose}>
      <Sheet
        open={open}
        onClose={onClose}
        title={title}
        busy={busy}
        testID="tip-sheet"
      >
        {body}
        {tip && error === 'refresh' && <Quiet small>Couldn’t refresh</Quiet>}
      </Sheet>
    </LeaveSheet>
  );
}

function Detail({
  tip,
  onView,
}: {
  tip: MyTipDetail;
  onView: (view: Ask) => void;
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
  const paid = tip.state === 'paid';
  // What is kept and the fee are facts of a paid tip only: nothing was kept of one that never was.
  const rows = sheetRows(tip, fee).filter(
    (row) => paid || row.minor === undefined,
  );
  const tag = reversal
    ? ({
        text: reversal.tag,
        tone: reversal.tone === 'done' ? 'wait' : 'bad',
      } as const)
    : (tipTag(tip.state) ?? ({ text: 'Paid', tone: 'good' } as const));
  const gone = tip.messageReported
    ? 'You reported this note. It is hidden, and TipMe is reviewing it.'
    : 'You hid this note.';
  const [wasHidden] = useState(tip.messageHidden);
  useReadOut(tip.messageHidden && !wasHidden ? gone : '');
  return (
    <>
      <Tag on="sheet" tone={tag.tone}>
        {tag.text}
      </Tag>
      {tip.messageHidden ? (
        <Slip>{gone}</Slip>
      ) : (
        tip.message && (
          <View style={styles.note}>
            <Txt weight={700} color={BRAND.black} style={styles.noteWords}>
              {tip.message}
            </Txt>
          </View>
        )
      )}
      {reversal && <Slip title={reversal.title}>{reversal.say}</Slip>}
      <Pairs
        rows={rows.map(
          (row) =>
            [
              row.label,
              row.minor !== undefined ? (
                <Money key={row.label} minor={row.minor} />
              ) : (
                row.value
              ),
            ] as const,
        )}
      />
      {tip.feeCoveredByTipMe && (
        <Quiet small>{FEE_WAIVER_RECIPIENT_COPY.tipCovered}</Quiet>
      )}
      {steps.length > 0 && (
        <Steps
          steps={steps.map((step, i) =>
            i === 0 ? { ...step, small: noteWhen(tip.at, new Date()) } : step,
          )}
        />
      )}
      {copy.tipFineNote && <Quiet small>{copy.tipFineNote}</Quiet>}
      <Acts>
        {tip.message && (
          <View style={styles.two}>
            <Button
              kind="quiet"
              label="Hide note"
              onPress={() => onView('hide')}
              style={styles.half}
            />
            <Button
              kind="quiet"
              label="Report note"
              onPress={() => onView('report')}
              style={styles.half}
            />
          </View>
        )}
        <GoButton
          label="Something wrong with this tip?"
          href="/dashboard/help"
        />
      </Acts>
    </>
  );
}

const styles = StyleSheet.create({
  note: {
    marginTop: 10,
    marginBottom: 6,
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderRadius: 22,
    borderCurve: 'continuous',
    backgroundColor: BRAND.lilac,
  },
  noteWords: { fontSize: 23, lineHeight: 29, letterSpacing: -0.7 },
  two: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  half: { flexGrow: 1 },
});
