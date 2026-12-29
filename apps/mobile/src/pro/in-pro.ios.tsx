import { View } from 'react-native';
import { PRO_LIST } from '@/lib/redesign-pro';
import { usePlanFees } from '@/lib/use-plan-fees';
import { Icon } from '~/ui/icon';
import { ListRow, Section } from '~/ui/list';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';

/** Everything in Pro, ticked. What isn't built yet stands under "Coming". */
export function InPro() {
  const fees = usePlanFees();
  const rates = fees.state === 'read' ? fees.fees : null;
  const built = PRO_LIST.map(({ title, items }) => ({
    title,
    names: items.filter((item) => !item.coming).map((item) => item.name),
  }));
  const coming = PRO_LIST.flatMap(({ items }) =>
    items.filter((item) => item.coming).map((item) => item.name),
  );
  return (
    <Screen title="In Pro" small>
      {rates && (
        <Section inset="icon">
          <Has name={`${rates.proPercent}% instead of ${rates.freePercent}%`} />
        </Section>
      )}
      {built.map(({ title, names }) => (
        <Section key={title} name={title} inset="icon">
          {names.map((name) => (
            <Has key={name} name={name} />
          ))}
        </Section>
      ))}
      {coming.length > 0 && (
        <Section name="Coming" inset="icon">
          {coming.map((name) => (
            <Has key={name} name={name} coming />
          ))}
        </Section>
      )}
    </Screen>
  );
}
function Has({ name, coming = false }: { name: string; coming?: boolean }) {
  const t = useTheme();
  return (
    <ListRow
      title={name}
      before={
        <View style={{ width: 28, alignItems: 'center' }}>
          <Icon
            name={coming ? 'clock' : 'check'}
            color={coming ? t.cardQuiet : t.link}
            size={17}
            width={3}
          />
        </View>
      }
    />
  );
}
