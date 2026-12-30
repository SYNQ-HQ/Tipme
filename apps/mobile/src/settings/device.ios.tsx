import { Panel } from '~/ui/parts';
import { Soft } from './parts';

/** Light or dark is the iPhone's own choice, for every app at once. */
export const SettingsDevice = () => (
  <Panel title="Light or dark">
    <Soft>
      TipMe follows your iPhone. Change it in the iPhone’s own Settings.
    </Soft>
  </Panel>
);
