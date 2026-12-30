import { Screen } from '~/ui/screen';
import { inGiving, ON_PAGE } from './place';
export const GivingPage = inGiving(
  'Page',
  () => (
    <Screen title="Page" testID="giving-page">
      {null}
    </Screen>
  ),
  { part: ON_PAGE, small: false },
);
