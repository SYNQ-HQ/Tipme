import { Chosen } from '~/pad/chosen';
import { FirstOf } from '~/pad/two';
import { Find } from '~/tips/find';

/** Search; beside it on an iPad, the tip that was chosen in it. */
export default function FindPage() {
  return (
    <FirstOf
      list={<Find />}
      draw={() => null}
      none={<Chosen icon="search" words="Choose a tip" />}
    />
  );
}
