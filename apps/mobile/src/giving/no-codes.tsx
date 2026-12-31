import { StyleSheet, View } from 'react-native';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { Alone } from '~/ui/parts';
import { Button } from '~/ui/press';
import { placeOf } from './places';

/** Paused, or not checked yet: why there is no code, and what the owner can do about it. */
export function NoCodes({
  organisation: { id, name, status, role, verification },
}: {
  organisation: GivingOrganisationDetail;
}) {
  if (status === 'suspended')
    return (
      <Alone
        icon="qr"
        title="No codes while you’re paused"
        body={`TipMe has paused ${name}, so its codes can’t be printed for now.`}
      />
    );
  return (
    <Alone
      icon="qr"
      title="Your codes come once TipMe has checked you"
      body="So no code goes up before you can take gifts."
    >
      {role === 'owner' && (
        <View style={styles.act}>
          <Button
            kind="purple"
            label={
              verification === 'submitted'
                ? 'See what you sent'
                : 'Send your details'
            }
            href={placeOf(id, 'check')}
          />
        </View>
      )}
    </Alone>
  );
}
/** A branch admin whose branch people can't give at. */
export const NoneNow = () => (
  <Alone
    icon="qr"
    title="No codes now"
    body="Your branch isn’t open to people who give."
  />
);

const styles = StyleSheet.create({ act: { alignItems: 'center' } });
