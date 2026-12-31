import { useLocalSearchParams } from 'expo-router';
import { AppPage } from '~/developers/app-pages';

/** `?tab=`: one of the pages about it; `?view=fees`: every fee it earned, as on the website. */
export default function AppScreen() {
  const { appId, tab, view } = useLocalSearchParams<{
    appId: string;
    tab?: string;
    view?: string;
  }>();
  return <AppPage key={appId} id={appId} tab={tab} fees={view === 'fees'} />;
}
