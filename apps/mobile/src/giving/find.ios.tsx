import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { giftsPath } from '@/lib/giving/dashboard-api';
import { giftCount } from '@/lib/redesign-giving-given';
import { Bar } from '~/ui/bar';
import { Group } from '~/ui/list';
import { Alone, LoadFailed, RowBones } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { WhenSeen } from '~/withdraw/parts';
import { seesBranches } from './branch-rule';
import { GiftRow } from './gift-row';
import { inGiving, type InGiving } from './place';
import { useGiftPages } from './use-gifts';

/** Typing stops this long before the search is asked. */
const PAUSE_MS = 300;

const Finds = inGiving('Search', Drawn, { small: false });
/** The Search tab: a gift by its reference, which is all the server looks through. */
export const FindGifts = () => (
  <>
    <Bar title="Search" />
    <WhenSeen>
      <Finds />
    </WhenSeen>
  </>
);

function Drawn({ organisation }: InGiving) {
  const [typed, setTyped] = useState('');
  const [asked, setAsked] = useState('');
  const q = typed.trim();
  useEffect(() => {
    const timer = setTimeout(() => setAsked(q), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [q]);
  return (
    <Screen
      title="Search"
      testID="giving-find"
      search={{ placeholder: 'Reference', onChange: setTyped }}
    >
      {!q ? (
        <Alone
          top
          icon="search"
          title="Search by reference"
          body="It’s on the giver’s receipt."
        />
      ) : q !== asked ? (
        <Looking />
      ) : (
        <Found
          key={q}
          q={q}
          id={organisation.id}
          branches={seesBranches(organisation)}
        />
      )}
    </Screen>
  );
}

const Looking = () => (
  <Group>
    <RowBones rows={4} faces label="Looking" />
  </Group>
);

function Found({
  q,
  id,
  branches,
}: {
  q: string;
  id: string;
  branches: boolean;
}) {
  const t = useTheme();
  const { rows, error, reload, more, showMore, busy } = useGiftPages(
    giftsPath(id, { q }),
    (cursor) => giftsPath(id, { q, cursor }),
  );
  if (!rows) return error ? <LoadFailed onRetry={reload} /> : <Looking />;
  if (rows.length === 0)
    return (
      <Alone
        top
        icon="search"
        title={`No gift has “${q}”`}
        body="Check the reference on the receipt."
      />
    );
  return (
    <View accessibilityLiveRegion="polite" style={styles.found}>
      <Txt kind="small" color={t.cardQuiet} style={styles.count}>
        {more ? `The newest ${rows.length}` : giftCount(rows.length)}
      </Txt>
      <Group inset="face">
        {rows.map((gift) => (
          <GiftRow key={gift.id} gift={gift} branches={branches} />
        ))}
      </Group>
      {more && (
        <Button
          full
          kind="quiet"
          label="Show more"
          busy={busy}
          onPress={() => void showMore()}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  found: { gap: 10 },
  count: { marginHorizontal: 4 },
});
