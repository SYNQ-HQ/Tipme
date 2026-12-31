import { FirstOf } from '~/pad/two';
import { OneTip } from '~/tips/one-tip';
import { Tips } from '~/tips/tips';

/** Every tip; beside them on an iPad, the newest one. */
export default function TipsPage() {
  return (
    <FirstOf
      list={<Tips />}
      draw={(newest) => <OneTip key={newest} tipId={newest} />}
    />
  );
}
