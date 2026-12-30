import { ownDevice } from '~/pad/room';
import { Panel } from '~/ui/parts';
import { Soft } from './parts';

/** Light or dark is the device's own choice, for every app at once. */
export const SettingsDevice = () => (
  <Panel title="Light or dark">
    <Soft>
      {`TipMe follows your ${ownDevice()}. Change it in the ${ownDevice()}’s own Settings.`}
    </Soft>
  </Panel>
);
