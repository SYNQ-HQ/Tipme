import { Linking, StyleSheet } from 'react-native';
import { Acts, Soft } from '~/settings/parts';
import { Panel, Problem, SwitchRow } from '~/ui/parts';
import { Button } from '~/ui/press';
import { useChoices } from './use-choices';

/** Settings: what this phone tells them. Nothing at all while TipMe sends none. */
export function PhoneAlertChoicesPanel() {
  const choices = useChoices();
  if (!choices) return null;
  const { blocked, on, all, allBusy, problem, kinds } = choices;
  return (
    <Panel title="On this phone" style={styles.list}>
      {blocked ? (
        <>
          <Soft>
            Notifications from TipMe are off in your phone’s settings.
          </Soft>
          <Acts>
            <Button
              label="Open phone settings"
              full
              onPress={() => void Linking.openSettings()}
            />
          </Acts>
        </>
      ) : (
        <>
          <SwitchRow
            on="sheet"
            first
            label="Notifications on this phone"
            small="Even when TipMe is closed."
            value={on}
            busy={allBusy}
            onChange={(next) => void all(next)}
          />
          {kinds.map(({ key, label, small, value, busy, onChange }) => (
            <SwitchRow
              key={key}
              on="sheet"
              label={label}
              small={small}
              value={value}
              busy={busy}
              onChange={onChange}
            />
          ))}
        </>
      )}
      <Problem>{problem}</Problem>
    </Panel>
  );
}

const styles = StyleSheet.create({
  list: { paddingTop: 20, paddingBottom: 8 },
});
