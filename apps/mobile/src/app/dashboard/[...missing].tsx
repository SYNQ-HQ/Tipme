import { usePathname } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { WEB_ORIGIN } from '~/native/config';
import { Empty } from '~/ui/parts';
import { Screen } from '~/ui/screen';

/** A link can name a page newer than the app on this phone. Not `followHref`: it would lead back here. */
export default function Missing() {
  const path = usePathname();
  return (
    <Screen>
      <Empty
        title="This page isn’t in the app yet."
        action={{
          label: 'Open it on the website',
          onPress: () =>
            void WebBrowser.openBrowserAsync(`${WEB_ORIGIN}${path}`, {
              controlsColor: '#7a32f9',
            }),
        }}
      />
    </Screen>
  );
}
