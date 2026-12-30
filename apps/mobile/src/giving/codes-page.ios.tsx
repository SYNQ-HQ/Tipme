import { Screen } from '~/ui/screen';
import { inGiving } from './place';
export const GivingCodes = inGiving(
  'Codes',
  () => (
    <Screen title="Codes" testID="giving-codes">
      {null}
    </Screen>
  ),
  { part: 'codes', small: false },
);
