import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { go, onPage } from '~/native/go';
import { SettingsPart } from '~/settings/settings';

/** What people see of someone is in the Page tab here: its address in Settings leads there. */
export default function SettingsPartScreen() {
  const router = useRouter();
  const { part } = useLocalSearchParams<{ part: string }>();
  const page = onPage(part);
  useEffect(() => {
    if (page) go(router, page, 'replace');
  }, [page, router]);
  return page ? null : <SettingsPart key={part} id={part} />;
}
