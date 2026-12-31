import { Link } from 'expo-router';
import type { ReactElement } from 'react';
import { View } from 'react-native';
import { symbol } from './icon';
import type { MenuItem } from './menu';

/** Takes what the link would do: the row inside already does it. */
const Held = ({ children }: { children: ReactElement; onPress?: unknown }) => (
  <View collapsable={false}>{children}</View>
);

/**
 * A row that also has a menu: held down, it lifts and shows what can be done with it. `href` is where a press
 * on it leads. Whatever is only in a menu is on the row's own page too.
 */
export function Hold({
  href,
  groups,
  children,
}: {
  href: string;
  groups: readonly (readonly MenuItem[])[];
  children: ReactElement;
}) {
  return (
    <Link href={href as never} asChild>
      <Link.Trigger>
        <Held>{children}</Held>
      </Link.Trigger>
      <Link.Menu>
        {groups.map((group, i) => (
          <Link.Menu key={i} inline>
            {group.map((item) => (
              <Link.MenuAction
                key={item.label}
                icon={item.icon && symbol(item.icon)}
                destructive={item.bad}
                onPress={item.onPress}
              >
                {item.label}
              </Link.MenuAction>
            ))}
          </Link.Menu>
        ))}
      </Link.Menu>
    </Link>
  );
}
