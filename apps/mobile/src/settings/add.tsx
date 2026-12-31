import { ListRow, Section } from '~/ui/list';
import { Screen } from '~/ui/screen';

/** Something more to run with this sign-in. */
export const Add = () => (
  <Screen title="Add" small testID="add">
    <Section inset="icon">
      <ListRow
        icon="shop"
        title="A business"
        small="Codes for your places. Tips reach your staff"
        href="/dashboard/business/apply"
      />
      <ListRow
        icon="tips"
        title="An organisation"
        small="A church, mosque or charity that takes gifts"
        href="/dashboard/giving/register"
      />
    </Section>
  </Screen>
);
