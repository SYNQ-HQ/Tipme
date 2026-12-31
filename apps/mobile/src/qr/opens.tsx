import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { PAGE_LINK } from '@/lib/poster-qr';
import { Icon } from '~/ui/icon';
import { ListPick, ListRow } from '~/ui/list';
import { Button } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import type { OpensProps } from './opens-props';

/** What the code opens: the row says it, and pressed, a sheet has each of them to choose from. */
export function Opens({ names, target, onChoose }: OpensProps) {
  const t = useTheme();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const opens = names.find((one) => one.id === target)?.name ?? '';
  const close = () => setOpen(false);
  return (
    <>
      <ListRow
        title="Opens"
        small={opens}
        label={`Opens: ${opens}`}
        end={<Icon name="updown" color={t.cardQuiet} size={20} />}
        onPress={() => setOpen(true)}
      />
      <Sheet open={open} title="What the code opens" onClose={close}>
        <ListPick
          options={names.map(({ id, name }) => ({
            id,
            label: name,
            small: id === PAGE_LINK ? undefined : 'Campaign',
          }))}
          value={target}
          onChange={(id) => {
            onChoose(id);
            close();
          }}
        />
        <View style={styles.more}>
          <Button
            kind="plain"
            label="New campaign"
            onPress={() => {
              close();
              router.push('/dashboard/campaigns/new' as never);
            }}
          />
        </View>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  more: { alignItems: 'center', marginTop: -16 },
});
