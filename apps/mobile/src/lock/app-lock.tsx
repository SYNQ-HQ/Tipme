import { ListRow, ListSwitch, Section } from '~/ui/list';
import { Screen } from '~/ui/screen';
import { faceWay } from './face-way';
import { faceOff, faceOn, useLock } from './lock';

/** The app's lock, once there is one (the board, batch 48). */
export function AppLock({
  onStart,
}: {
  onStart: (what: 'change' | 'off') => void;
}) {
  const { face } = useLock();
  const way = faceWay();
  return (
    <Screen testID="app-lock" offline={false}>
      <Section foot="Locks when you close TipMe, or a minute after you leave it.">
        <ListSwitch label="Lock TipMe" value onChange={() => onStart('off')} />
        {way && (
          <ListSwitch
            label={`Open with ${way.name}`}
            value={face !== 'off'}
            onChange={(on) => (on ? void faceOn('Unlock TipMe') : faceOff())}
          />
        )}
        <ListRow
          title="Change app PIN"
          chev
          role="button"
          onPress={() => onStart('change')}
        />
      </Section>
    </Screen>
  );
}
