import {
  useGivingAmounts,
  useGivingSwitches,
  useInTurn,
  type AskSwitch,
} from '@/app/dashboard/giving/sections/use-giving-asks';
import { formatNaira } from '@/lib/demo-amount';
import { whyNot } from '@/lib/redesign-giving-start';
import { Priced } from '~/business/parts';
import { EditPage } from '~/page/edit';
import { ListField, ListRow, ListSwitch, Section } from '~/ui/list';
import { buzz } from '~/ui/press';
import { say } from '~/ui/toast';
import { inGiving, type InGiving } from './place';

const TITLE = 'What people are asked';
const ORDER = ['First', 'Second', 'Third'] as const;

/** What people are asked when they give. A switch is kept at once; only the amounts wait for the tick. */
export const Asked = inGiving(TITLE, Drawn, { part: 'details' });

function Drawn({ organisation, page }: InGiving) {
  const props = { organisation, onChange: page.onChange, inTurn: useInTurn() };
  const { on, refused, turn } = useGivingSwitches(props);
  const { picks, type, errors, failed, busy, save } = useGivingAmounts(props);
  const toggle = (key: AskSwitch, label: string, small: string) => (
    <ListSwitch
      key={key}
      label={label}
      small={small}
      value={on(key)}
      onChange={(next) =>
        void turn(key, next).then((saved) => saved && say('Saved'))
      }
    />
  );
  const why = (...keys: AskSwitch[]) =>
    refused && keys.includes(refused.key)
      ? `We couldn’t save that. ${whyNot(refused.text)}`
      : undefined;
  const wrong = [
    ...new Set(errors.filter(Boolean)),
    failed && `We couldn’t save them. ${whyNot(failed)}`,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <EditPage
      title={TITLE}
      changed={picks.some(
        (pick, i) =>
          pick !==
          formatNaira(organisation.quickPicksMinor[i]!).replace(/^₦/, ''),
      )}
      busy={busy}
      save={async () => {
        const saved = await save();
        if (saved) {
          buzz.done();
          say('Saved');
        }
        return saved;
      }}
      testID="giving-asked"
    >
      <Section foot={why('askName', 'otherAsksPurpose')} bad>
        {toggle('askName', 'Their name', 'They can leave it empty')}
        {toggle(
          'otherAsksPurpose',
          'What it’s for',
          'Only when they choose Other',
        )}
      </Section>
      <Section
        name="Amounts to tap"
        foot={
          wrong ? <Priced of={wrong} /> : 'People can always type their own.'
        }
        bad={wrong !== ''}
      >
        {ORDER.map((name, i) => (
          <ListField
            key={name}
            label={name}
            lead="₦"
            right
            keyboardType="decimal-pad"
            value={picks[i]}
            editable={!busy}
            onChangeText={(next) => type(i, next)}
          />
        ))}
      </Section>
      <Section foot={why('weeklySummary')} bad>
        {organisation.plan === 'pro' ? (
          toggle(
            'weeklySummary',
            'Weekly email',
            'What was given, every Monday',
          )
        ) : (
          <ListRow title="Weekly email" small="Comes with Giving Pro" />
        )}
      </Section>
    </EditPage>
  );
}
