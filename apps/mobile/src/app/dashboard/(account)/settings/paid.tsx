import { useLocalSearchParams } from 'expo-router';
import { BankPage } from '~/settings/bank-page';
import { WithPage } from '~/settings/with-page';

/** `?open=bank`: a link that came for the bank itself (settings/[part].tsx). */
export default function PaidScreen() {
  const { open } = useLocalSearchParams<{ open?: string }>();
  return (
    <WithPage>
      <BankPage linked={open === 'bank'} />
    </WithPage>
  );
}
