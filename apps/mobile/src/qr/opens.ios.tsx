import { useRouter } from 'expo-router';
import { Icon } from '~/ui/icon';
import { ListRow } from '~/ui/list';
import { Pull } from '~/ui/pull';
import { useTheme } from '~/ui/theme';
import type { OpensProps } from './opens-props';

/** What the code opens: a menu of the page and each campaign. */
export function Opens({ names, target, onChoose }: OpensProps) {
  const t = useTheme();
  const router = useRouter();
  const opens = names.find((one) => one.id === target)?.name ?? '';
  return (
    <Pull
      groups={[
        names.map((one) => ({
          label: one.name,
          on: one.id === target,
          onPress: () => onChoose(one.id),
        })),
        [
          {
            label: 'New campaign',
            icon: 'plus',
            onPress: () => router.push('/dashboard/campaigns/new' as never),
          },
        ],
      ]}
    >
      <ListRow
        title="Opens"
        value={opens}
        label={`Opens: ${opens}`}
        end={<Icon name="updown" color={t.cardQuiet} size={13} width={3} />}
      />
    </Pull>
  );
}
