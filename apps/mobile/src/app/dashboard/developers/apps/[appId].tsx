import { useLocalSearchParams } from 'expo-router';
import { AppPage } from '~/developers/app';

/** `?tab=` chooses what is shown first; `?view=fees`: every fee the app earned. */
export default function OneApp() {
  const {
    appId = '',
    tab,
    view,
  } = useLocalSearchParams<{ appId?: string; tab?: string; view?: string }>();
  return (
    <AppPage key={appId} clientId={appId} tab={tab} fees={view === 'fees'} />
  );
}
