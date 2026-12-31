import { useMemo, useState, type ReactElement } from 'react';
import { HeldContext } from './held';
import type { MenuItem } from './menu';
import { MenuBox, type Spot } from './menu-box';
import { buzz } from './press';

/**
 * A row that also has a menu: held down, what can be done with it opens under the finger. A press on it does what
 * it always did. Whatever is only in a menu is on the row's own page too.
 */
export function Hold({
  groups,
  children,
}: {
  href: string;
  groups: readonly (readonly MenuItem[])[];
  children: ReactElement;
}) {
  const [from, setFrom] = useState<Spot | null>(null);
  const held = useMemo(
    () => ({
      onLongPress: ({
        nativeEvent,
      }: {
        nativeEvent: { pageX: number; pageY: number };
      }) => {
        buzz.held();
        setFrom({
          x: nativeEvent.pageX,
          y: nativeEvent.pageY,
          width: 0,
          height: 0,
        });
      },
    }),
    [],
  );
  return (
    <HeldContext value={held}>
      {children}
      <MenuBox
        kind="held"
        from={from}
        groups={groups}
        onClose={() => setFrom(null)}
      />
    </HeldContext>
  );
}
