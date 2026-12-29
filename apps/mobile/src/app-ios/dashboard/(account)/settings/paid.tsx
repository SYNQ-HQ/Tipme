import { useLocalSearchParams } from 'expo-router';
import { BankPage } from '~/settings/bank-page';

/** `?open=bank`: a link that came for the bank itself (settings/[part].tsx). */
export default function PaidScreen() {
  const { open } = useLocalSearchParams<{ open?: string }>();
  return <BankPage linked={open === 'bank'} />;
}
