import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WITHDRAW_SPLIT_COPY } from '@tipme/contracts/copy';
import { useWithdrawalPin } from '@/components/dashboard-redesign/use-withdrawal-pin';
import { useOnline } from '@/components/use-online';
import { holderName } from '@/lib/bank-holder-name';
import { arrivesLine } from '@/lib/redesign-withdraw';
import { bankLabel } from '@/lib/withdrawal-bank';
import { useBackFromPartner } from '~/settings/back-from-partner';
import { Flow, type FlowPage } from '~/shell/flow';
import { useSheetLeave } from '~/shell/sheet-leave';
import { Section, ValueRow } from '~/ui/list';
import { Money } from '~/ui/money';
import { Alone, LoadFailed, Notice } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { OnSheet, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Amount, AmountWait } from '~/withdraw/amount';
import { AWAY, Mark, One } from '~/withdraw/page';
import { ConfirmPage, usePinPages } from '~/withdraw/pin-pages';
import {
  bankWait,
  needsAccount,
  SetUpAccount,
  useBusinessBank,
} from './bank-page';
import { Nothing, useBusinessHere, type InBusiness } from './place';
import { useBusinessWithdraw, type BusinessOut } from './withdraw-model';

const HOME = '/dashboard/business';

/**
 * A business's share of tips to its bank (the board, batch 24): one sheet, with the same steps, PIN and waits as
 * a person's own withdrawal (withdraw/flow.ios.tsx).
 */
export function BusinessWithdraw() {
  const { here, without, retry } = useBusinessHere();
  const visit = useBackFromPartner();
  return (
    <OnSheet value>
      {here?.owner ? (
        <Steps key={`${here.business.id} ${visit}`} here={here} />
      ) : (
        <Before>
          {here ? (
            <Alone icon="lock" title="Only an owner can withdraw" />
          ) : without === 'failed' ? (
            <LoadFailed onRetry={retry} />
          ) : without === 'loading' ? null : (
            <Nothing />
          )}
        </Before>
      )}
    </OnSheet>
  );
}

/** The sheet while there is no business to withdraw from. */
function Before({ children }: { children: React.ReactNode }) {
  const leave = useSheetLeave(false, HOME);
  return (
    <Flow
      onBack={leave}
      leave={{ label: 'Close', icon: 'xmark', onPress: leave }}
      pages={[
        {
          key: 'main',
          title: 'Withdraw',
          small: true,
          body: children ? <Screen middle>{children}</Screen> : <AmountWait />,
        },
      ]}
    />
  );
}

function Steps({
  here: { business, page, money: shared },
}: {
  here: InBusiness;
}) {
  const online = useOnline();
  const { money, model, out } = useBusinessWithdraw(
    business.id,
    business.suspendedReason,
  );
  const pin = useWithdrawalPin();
  const pins = usePinPages(pin);
  const [confirming, setConfirming] = useState(false);
  const { loaded, state } = money;
  const quote = loaded.kind === 'ready' ? loaded.quote : null;
  const wait = bankWait(money);
  const noBank =
    quote?.state === 'no_destination' ||
    (quote?.state === 'destination_pending' && quote.reason === 'name_changed');
  // The business's other pages have read its money too.
  const readAgain = () => void shared?.load();
  const { own, steps } = useBusinessBank({
    money,
    wanted: noBank,
    onSaved: readAgain,
  });
  const close = useSheetLeave(model.busy || pins.busy || steps.busy, HOME);
  const leave = () => {
    if (out) readAgain();
    close();
  };
  const needsPin = pin.state?.required ?? false;
  const amount =
    state.canWithdraw && !needsAccount(money) && !pins.closed && pin.known;
  // A read that leaves nothing to confirm closes the last step, so it never comes back unasked.
  if (confirming && !model.busy && (!amount || !model.derived?.figures))
    setConfirming(false);

  const main = () => {
    if (loaded.kind === 'loading') return <AmountWait />;
    if (loaded.kind === 'failed')
      return (
        <Screen testID="withdraw" offline={AWAY}>
          <LoadFailed onRetry={money.load} />
        </Screen>
      );
    if (loaded.kind === 'off' || !page.sharesOn)
      return (
        <One
          icon="clock"
          title="Sharing isn’t open yet"
          body="The business’s share of tips is ready here once it is."
        />
      );
    if (needsAccount(money))
      return <SetUpAccount money={money} online={online} />;
    if (noBank)
      return (
        <One
          icon="bank"
          title="Where should its share go?"
          body={
            quote.state === 'no_destination'
              ? 'The business’s own account, in the business’s name.'
              : state.notice.body
          }
          foot={
            <Button
              full
              kind="purple"
              label="Choose bank"
              onPress={() => steps.open('banks')}
            />
          }
        />
      );
    if (!state.canWithdraw)
      return (
        <One
          icon={quote ? 'clock' : 'warn'}
          title={wait?.title ?? state.notice.title}
          body={wait?.body ?? state.notice.body}
          foot={
            quote ? (
              wait?.changed && (
                <Button
                  full
                  kind="plain"
                  label="This wasn’t me"
                  href="/dashboard/help"
                />
              )
            ) : (
              <Button
                full
                kind="purple"
                label="Try again"
                onPress={() => void money.load()}
              />
            )
          }
        />
      );
    if (!pin.known) return <AmountWait />;
    if (pins.closed) return pins.closed(leave);
    return (
      <Amount
        model={model}
        online={online}
        sending={confirming}
        onBank={() => steps.open('account')}
        onContinue={() => setConfirming(true)}
      >
        {state.extraNotices.map((notice) => (
          <Notice key={notice.body} title={notice.title} body={notice.body} />
        ))}
        {quote?.inReview && (
          <Notice
            quiet
            icon="clock"
            body="A withdrawal is being checked by our payment partner."
          />
        )}
      </Amount>
    );
  };
  const pages: FlowPage[] = [
    { key: 'main', title: 'Withdraw', small: true, body: main() },
    ...steps.pages,
    ...(confirming && amount
      ? [
          {
            key: 'confirm',
            title: needsPin ? 'Enter PIN' : 'Check and confirm',
            small: true,
            held: model.busy,
            body: (
              <ConfirmPage
                model={model}
                holder={holderName(own.data?.destination?.accountName)}
                needsPin={needsPin}
                online={online}
                asking={pins.busy}
                problem={pins.problem}
                onClose={() => setConfirming(false)}
                onPinRefused={() => {
                  setConfirming(false);
                  void pin.reload();
                }}
                onForgot={pins.forgot}
                onSent={() => undefined}
              />
            ),
          },
        ]
      : []),
    ...pins.pages,
    ...(out
      ? [
          {
            key: 'out',
            title: 'Withdrawal',
            small: true,
            // It has been sent: there is no way back to sending it.
            held: true,
            done: leave,
            body: <Gone out={out} />,
          },
        ]
      : []),
  ];
  return (
    <Flow
      pages={pages}
      onBack={() => {
        if (pins.pages.length > 0) pins.back();
        else if (confirming) setConfirming(false);
        else if (steps.pages.length > 0) steps.back();
      }}
      leave={{ label: 'Close', icon: 'xmark', onPress: leave }}
    />
  );
}

/** On its way: how much arrives, where, and what it took. */
function Gone({ out }: { out: BusinessOut }) {
  const t = useTheme();
  return (
    <Screen testID="withdrawal">
      <View style={styles.top} accessibilityLiveRegion="polite">
        <Mark icon="check" tone="good" />
        <Txt kind="lead" color={t.ink} center accessibilityRole="header">
          <Money minor={out.receiveMinor} /> is on its way
        </Txt>
        <Txt color={t.cardQuiet} center style={styles.body}>
          {out.parts > 1
            ? WITHDRAW_SPLIT_COPY.mayArrive(out.parts)
            : `${arrivesLine(false)}.`}
        </Txt>
      </View>
      <Section>
        {[
          <ValueRow key="to" label="To">
            {bankLabel(out.bank)}
          </ValueRow>,
          <ValueRow key="from" label="From the balance">
            <Money minor={out.takenMinor} />
          </ValueRow>,
          out.takenMinor > out.receiveMinor && (
            <ValueRow key="fee" label="Transfer fee">
              <Money minor={out.takenMinor - out.receiveMinor} />
            </ValueRow>
          ),
        ].filter(Boolean)}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  top: { alignItems: 'center', gap: 4, marginTop: 24, marginBottom: 20 },
  body: { maxWidth: 320 },
});
