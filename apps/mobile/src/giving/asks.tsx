import { View } from 'react-native';
import {
  useGivingAmounts,
  useGivingSwitches,
  useInTurn,
  type AskSwitch,
} from '@/app/dashboard/giving/sections/use-giving-asks';
import { useOnline } from '@/components/use-online';
import { whyNot } from '@/lib/redesign-giving-start';
import { Priced } from '~/business/parts';
import { Field } from '~/ui/field';
import { Panel, Problem, SwitchRow } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import type { Opened } from './page';
import { Acted, SheetActs } from './parts';
import { placeOf } from './places';

const ORDER = ['First', 'Second', 'Third'];

/** What people are asked when they give. Each switch saves by itself; only the amounts wait for a button. */
export function GivingAsks({ organisation, page }: Opened) {
  const props = { organisation, onChange: page.onChange, inTurn: useInTurn() };
  const { on, refused, turn } = useGivingSwitches(props);
  const toggle = (
    key: AskSwitch,
    label: string,
    small: string,
    first = true,
  ) => (
    <>
      <SwitchRow
        on="sheet"
        first={first}
        label={label}
        small={small}
        value={on(key)}
        onChange={(next) =>
          void turn(key, next).then((saved) => saved && say('Saved'))
        }
      />
      <Problem>
        {refused?.key === key
          ? `We couldn’t save that. ${whyNot(refused.text)}`
          : null}
      </Problem>
    </>
  );
  return (
    <Screen title="What people are asked" testID="giving-asks">
      <Panel>
        {toggle(
          'askName',
          'Ask people their name',
          'They can still leave it empty',
        )}
        {toggle(
          'otherAsksPurpose',
          'Ask what a gift is for',
          'Only when they choose “Other”',
          false,
        )}
      </Panel>
      <Amounts {...props} />
      <Panel>
        {organisation.plan === 'pro' ? (
          toggle(
            'weeklySummary',
            'Summary by email each week',
            'What was given, every Monday',
          )
        ) : (
          <Acted
            first
            title="Summary by email each week"
            small="Comes with Giving Pro"
          >
            {organisation.role === 'owner' && (
              <Button
                label="See Giving Pro"
                kind="quiet"
                small
                href={placeOf(organisation.id, 'plan')}
              />
            )}
          </Acted>
        )}
      </Panel>
    </Screen>
  );
}

function Amounts(props: Parameters<typeof useGivingAmounts>[0]) {
  const t = useTheme();
  const { picks, type, errors, failed, busy, minimum, save } =
    useGivingAmounts(props);
  const online = useOnline();
  return (
    <Panel title="Amounts to tap">
      <Txt kind="small" color={t.sheetQuiet}>
        <Priced
          of={`People can always type their own. Each is at least ${minimum}.`}
        />
      </Txt>
      <View>
        {picks.map((pick, i) => (
          <Field
            key={ORDER[i]}
            label={ORDER[i]!}
            lead="₦"
            digits
            keyboardType="decimal-pad"
            value={pick}
            problem={errors[i]}
            onChangeText={(next) => type(i, next)}
          />
        ))}
      </View>
      <Problem>{failed && `We couldn’t save them. ${whyNot(failed)}`}</Problem>
      <SheetActs>
        <Button
          label="Save amounts"
          kind="purple"
          full
          busy={busy}
          disabled={!online}
          onPress={() => void save().then((saved) => saved && say('Saved'))}
        />
      </SheetActs>
    </Panel>
  );
}
