import type { OwnPayoutDestinationState } from '@tipme/contracts';
import type { BusinessMoneyModel } from '@/app/dashboard/business/sections/use-business-money';
import { usePanel } from '@/components/dashboard/use-panel';
import { whenAt } from '@/lib/redesign-withdraw';
import { useBackFromPartner } from '~/settings/back-from-partner';
import { SheetFlow } from '~/shell/sheet-flow';
import { Section } from '~/ui/list';
import { LoadFailed, Notice, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { say } from '~/ui/toast';
import { AccountPage, useBankPages } from '~/withdraw/bank-pages';
import { One, Wrong } from '~/withdraw/page';
import { inBusiness, type InBusiness } from './place';

const RULE = 'We wait 24 hours after a bank change, to keep your money safe.';

/** Why the business can't be paid to its bank yet; null while it can. */
export function bankWait({ loaded, state }: BusinessMoneyModel) {
  const quote = loaded.kind === 'ready' ? loaded.quote : null;
  if (quote?.state !== 'destination_pending') return null;
  return quote.reason === 'new_bank' && quote.until
    ? {
        title: `Withdrawals open ${whenAt(quote.until).replaceAll(' ', '\u00a0')}`,
        body: RULE,
        /** Someone else may have changed it. */
        changed: true,
      }
    : { ...state.notice, changed: false };
}
/** Its payout account with our payment partner comes before its bank. */
export const needsAccount = ({ loaded }: BusinessMoneyModel) =>
  loaded.kind === 'ready' &&
  (loaded.balance.payoutAccount === 'needed' ||
    loaded.balance.payoutAccount === 'setting_up');

/** The business's own bank, and the steps that change it: Withdraw's, with the business's address. */
export function useBusinessBank({
  money,
  wanted,
  onSaved,
}: {
  money: BusinessMoneyModel;
  wanted: boolean;
  onSaved: () => void;
}) {
  const path = `${money.base}/payout-destination`;
  const own = usePanel<OwnPayoutDestinationState>(path, { resync: false });
  const wait = bankWait(money);
  const about = wait && (
    <Notice quiet icon="clock" title={wait.title} body={wait.body} />
  );
  const steps = useBankPages({
    collect: null,
    reload: own.reload,
    own,
    wanted,
    path,
    nameFromBank: true,
    about,
    onSaved: () => {
      void own.reload();
      void money.load();
      onSaved();
      say('Bank account saved');
    },
  });
  return { own, about, steps };
}

/** Setting up its payout account, on our payment partner's own page. */
export const SetUpAccount = ({
  money,
  online,
}: {
  money: BusinessMoneyModel;
  online: boolean;
}) => {
  const started =
    money.loaded.kind === 'ready' &&
    money.loaded.balance.payoutAccount === 'setting_up';
  return (
    <One
      icon="bank"
      title={
        started ? 'Finish its payout account' : 'Set up its payout account'
      }
      body="Our payment partner asks for the business’s registered name and a bank account in that name."
      foot={
        <Button
          full
          kind="purple"
          label="Continue"
          busy={money.settingUp}
          disabled={!online}
          onPress={() => void money.setUpAccount()}
        />
      }
    >
      <Wrong>{money.setupError}</Wrong>
    </One>
  );
};

/** Where the business's share goes. Owners only. */
export const BusinessBank = inBusiness('Bank account', Drawn, { rows: 3 });

function Drawn(here: InBusiness) {
  const visit = useBackFromPartner();
  if (here.money) return <Bank key={visit} money={here.money} />;
  return (
    <Screen title="Bank account" small>
      <Section foot={here.owner ? undefined : 'Only an owner can see this.'}>
        {here.owner && <RowBones rows={3} label="Loading your bank account" />}
      </Section>
    </Screen>
  );
}

function Bank({ money }: { money: BusinessMoneyModel }) {
  const { own, about, steps } = useBusinessBank({
    money,
    wanted: false,
    onSaved: () => undefined,
  });
  return (
    <SheetFlow
      pages={[
        {
          key: 'paid',
          title: 'Bank account',
          small: true,
          body:
            money.loaded.kind === 'failed' ? (
              <Screen>
                <LoadFailed onRetry={money.load} />
              </Screen>
            ) : needsAccount(money) ? (
              <SetUpAccount money={money} online />
            ) : (
              <AccountPage
                collect={null}
                own={own}
                onChange={() => steps.open('banks')}
              >
                {about}
              </AccountPage>
            ),
        },
        ...steps.pages,
      ]}
      onBack={steps.back}
    />
  );
}
