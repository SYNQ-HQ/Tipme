import { FirstOf } from '~/pad/two';
import { BankPage } from '~/settings/bank-page';
import { SecurityPage } from '~/settings/security-page';
import { More } from './more';

/** The account: its list, or beside it on an iPad, the first thing in it. */
export const Account = () => (
  <FirstOf
    list={<More />}
    draw={(first) =>
      first === 'paid' ? <BankPage linked={false} /> : <SecurityPage />
    }
  />
);
