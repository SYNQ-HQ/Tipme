import { Dot } from '~/ui/parts';
import { useTheme } from '~/ui/theme';

/** Something to do in that part. */
export function NeedDot() {
  const { look } = useTheme();
  return (
    <Dot
      label="Needs your attention"
      color={look === 'dark' ? '#ffd48a' : '#d92d20'}
    />
  );
}
