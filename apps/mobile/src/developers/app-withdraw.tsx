import { useCallback, useState } from 'react';
import type { AppEarningsView } from '@tipme/contracts';
import { useWithdrawalPin } from '@/components/dashboard-redesign/use-withdrawal-pin';
import { useOnline } from '@/components/use-online';
import { holderName } from '@/lib/bank-holder-name';
import { earningsState } from '@/lib/developers/app-earnings-words';
import { developerAppsApi } from '@/lib/developers/developer-api';
import { developerHref } from '@/lib/developers/developer-paths';
import { Flow, type FlowPage } from '~/shell/flow';
import { useSheetLeave } from '~/shell/sheet-leave';
import { Alone, LoadFailed } from '~/ui/parts';
import { Button, buzz } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { Amount, AmountWait } from '~/withdraw/amount';
import { Gone } from '~/withdraw/gone';
import type { AmountModel, Out } from '~/withdraw/model';
import { One } from '~/withdraw/page';
import { ConfirmPage, usePinPages } from '~/withdraw/pin-pages';
import { whyNot } from './app-money-pages';
import { CHECK } from './open';
import { useRead } from './parts';
import { devPlace } from './places';
import { isClientId } from './use-app';
import { useAppWithdraw } from './use-app-money';

/**
 * What an app earned to the person's bank (the board, batch 26): one sheet, with the same steps, PIN and waits as
 * their own withdrawal (withdraw/flow.ios.tsx).
 */
export const AppWithdraw = ({ id }: { id: string }) =>
  isClientId(id) ? (
    <Read id={id} />
  ) : (
    <Before under={developerHref.apps}>
      <Alone
        icon="search"
        title="We can’t find this app"
        body="It may have been deleted."
      />
    </Before>
  );

/** The sheet while there is nothing to withdraw from. */
function Before({
  under,
  children,
}: {
  under: string;
  children?: React.ReactNode;
}) {
  const leave = useSheetLeave(false, under);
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

function Read({ id }: { id: string }) {
  const { value, reload } = useRead(
    useCallback(() => developerAppsApi.earnings(id), [id]),
  );
  const under = devPlace.app(id, 'earnings');
  if (value.kind === 'loading') return <Before under={under} />;
  if (value.kind === 'failed')
    return (
      <Before under={under}>
        <LoadFailed onRetry={reload} body={CHECK} />
      </Before>
    );
  return (
    <Steps
      id={id}
      under={under}
      view={value.data}
      reload={async () => void (await reload())}
    />
  );
}

/** What is ready, as Withdraw's own amount and PIN steps read it; every rule stays useAppWithdraw()'s. */
function useModel(
  id: string,
  view: AppEarningsView,
  reload: () => Promise<void>,
) {
  const of = useAppWithdraw({ clientId: id, view, reload });
  const { figures, sent } = of;
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState('');
  const available = BigInt(view.readyMinor);
  // Only whole naira go; the kobo stay for the next one.
  const withdrawable = (available / 100n) * 100n;
  const chosen =
    figures.amountMinor === null ? null : BigInt(figures.amountMinor);
  const small = chosen !== null && chosen < BigInt(view.minimumMinor);
  const over = chosen !== null && chosen > withdrawable;
  const { bank } = view.payout;
  const fee = BigInt(view.withdrawalFeeMinor);
  const by = fee > 0n ? ('user' as const) : ('tipme' as const);
  const type = (text: string) => {
    setChecked(false);
    setError('');
    of.choose(text);
  };
  const model: AmountModel = {
    raw: of.typed,
    busy: of.busy,
    checked,
    // Too little is said once typing has paused; too much, in the amount's own words.
    error: error || (over || (small && !checked) ? '' : (figures.error ?? '')),
    done: sent,
    check: () => setChecked(true),
    type,
    choose: (minor) => type((minor / 100n).toString()),
    derived: bank && {
      ready: {
        state: 'ready',
        inReview: false,
        withdrawableMinor: withdrawable.toString(),
        ledgerMinor: view.readyMinor,
        providerMinor: view.readyMinor,
        feeMinor: view.withdrawalFeeMinor,
        capsMinor: [],
        partial: false,
        bankDetailsNeeded: false,
        heldElsewhere: false,
        feePaidBy: by,
        ordinalToday: 1,
        freePerDay: 0,
        destination: { bankName: bank.name, last4: bank.last4 },
      },
      available,
      withdrawable,
      chosen,
      tooSmall: false,
      figures:
        figures.arrivesMinor === null
          ? null
          : {
              feeMinor: fee,
              feePaidBy: by,
              receiveMinor: BigInt(figures.arrivesMinor),
            },
      firstNote: null,
      state: { canWithdraw: whyNot(view) === null, partsFor: () => 1 },
    },
    send: async (pin) => {
      const answer = await of.send(pin);
      if (answer.kind === 'refused') setError(answer.message);
      if (answer.kind !== 'sent') return answer;
      buzz.done();
      // It is shown from the answer itself (`out`).
      return { kind: 'gone' };
    },
  };
  const out: Out | null = sent && {
    receiveMinor: BigInt(sent.arrivesMinor),
    takenMinor: BigInt(sent.amountMinor),
    bank: { bankName: sent.bank.name, last4: sent.bank.last4 },
    parts: 1,
  };
  return { model, out };
}

function Steps({
  id,
  under,
  view,
  reload,
}: {
  id: string;
  under: string;
  view: AppEarningsView;
  reload: () => Promise<void>;
}) {
  const online = useOnline();
  const { model, out } = useModel(id, view, reload);
  const pin = useWithdrawalPin();
  const pins = usePinPages(pin);
  const [confirming, setConfirming] = useState(false);
  const leave = useSheetLeave(model.busy || pins.busy, under);
  const needsPin = pin.state?.required ?? false;
  const not = whyNot(view);
  const amount = !not && !pins.closed && pin.known;
  // A read that leaves nothing to confirm closes the last step, so it never comes back unasked.
  if (confirming && !model.busy && (!amount || !model.derived?.figures))
    setConfirming(false);

  const main = () => {
    if (earningsState(view) === 'closed')
      return <One icon="clock" title="App earnings aren’t open yet" />;
    if (not)
      return (
        <One
          icon="clock"
          title="Nothing can go yet"
          body={not.words}
          foot={
            not.check && (
              <Button
                full
                kind="purple"
                label="Check who I am"
                href="/dashboard/withdraw"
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
        note=""
        onContinue={() => setConfirming(true)}
      />
    );
  };
  const pages: FlowPage[] = [
    { key: 'main', title: 'Withdraw', small: true, body: main() },
    ...(confirming && amount
      ? [
          {
            key: 'confirm',
            title: pins.how.typed(needsPin) ? 'Enter PIN' : 'Check and confirm',
            small: true,
            held: model.busy,
            body: (
              <ConfirmPage
                model={model}
                holder={holderName(view.payout.bank?.accountName)}
                needsPin={needsPin}
                how={pins.how}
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
      }}
      leave={{ label: 'Close', icon: 'xmark', onPress: leave }}
    />
  );
}
