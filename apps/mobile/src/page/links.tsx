import { PRO_LINK_LIMIT, type SocialLink } from '@tipme/contracts';
import type { ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import Swipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { PRO } from '@/lib/dashboard-nav';
import type { LinkRow } from '@/lib/link-editor';
import { bareLink } from '@/lib/redesign-settings';
import { siteOf, useLinks } from '@/components/dashboard-redesign/use-links';
import { Icon } from '~/ui/icon';
import { ListRow, ListSwitch, Section } from '~/ui/list';
import { Empty, Problem, Slip } from '~/ui/parts';
import { Screen } from '~/ui/screen';
import { BRAND, useTheme } from '~/ui/theme';
import { Order } from './order';

const ADD = '/dashboard/page/links/add';
const HOW =
  Platform.OS === 'android'
    ? {
        many: 'Drag to reorder. Tap one to change or remove it.',
        one: 'Tap one to change or remove it.',
      }
    : { many: 'Drag to reorder, swipe to remove.', one: 'Swipe to remove.' };

/** The page's links: pressed, one has its own page; dragged, they change places; swiped, one goes. */
export function Links() {
  const t = useTheme();
  const links = useLinks();
  const { rows, limit, pro, over, busy, problem, kept } = links;
  if (rows.length === 0 && kept.length === 0)
    return (
      <Screen title="Links" small middle testID="edit-links">
        <Empty
          art={<Icon name="camp" color={t.cardQuiet} size={44} />}
          title="No links yet"
          body="Show people where else to find you."
          action={{ label: 'Add link', href: ADD }}
        />
      </Screen>
    );
  const drags = pro && !over && rows.length > 1;
  const row = (link: LinkRow, i: number, grip?: ReactNode) => (
    <Removed
      key={link.url}
      link={link}
      onRemove={() => void links.remove(link)}
    >
      <ListRow
        title={siteOf(link)}
        small={bareLink(link.url)}
        lines={1}
        before={grip}
        end={link.featured && <Icon name="star" color={t.link} size={15} />}
        label={`${siteOf(link)}, ${bareLink(link.url)}${link.featured ? ', the large one' : ''}`}
        href={`/dashboard/page/links/one?url=${encodeURIComponent(link.url)}`}
        acts={[
          ...(drags && i > 0
            ? [
                {
                  name: 'up',
                  label: 'Move up',
                  onPress: () => void links.move(link, -1),
                },
              ]
            : []),
          ...(drags && i < rows.length - 1
            ? [
                {
                  name: 'down',
                  label: 'Move down',
                  onPress: () => void links.move(link, 1),
                },
              ]
            : []),
          {
            name: 'remove',
            label: 'Remove',
            onPress: () => void links.remove(link),
          },
        ]}
      />
    </Removed>
  );
  return (
    <Screen title="Links" small held={busy} testID="edit-links">
      <Problem>{problem}</Problem>
      {over && (
        <Slip>{`Your page shows up to ${limit}. Remove ${rows.length - limit} to change the others.`}</Slip>
      )}
      <Section
        foot={`${rows.length} of ${limit}. ${drags ? HOW.many : rows.length > 0 ? HOW.one : ''}`.trim()}
      >
        {drags ? (
          <Order
            key="order"
            items={rows}
            keyOf={(link) => link.url}
            disabled={busy}
            onMove={(link, by) => links.move(link, by)}
          >
            {row}
          </Order>
        ) : (
          rows.map((link, i) => row(link, i))
        )}
        {rows.length < limit && (
          <ListRow
            key="add"
            title="Add link"
            ink="link"
            href={ADD}
            chev={false}
          />
        )}
      </Section>
      {!pro && rows.length >= limit && (
        <Section>
          <ListRow title={`Add up to ${PRO_LINK_LIMIT} with Pro`} href={PRO} />
        </Section>
      )}
      {kept.length > 0 && (
        <Section
          name="Kept from Pro"
          foot="Not shown. These come back with Pro."
        >
          {kept.map(({ link, name, remove }) => (
            <Removed key={link.url} link={link} onRemove={() => void remove()}>
              <ListRow title={siteOf(link)} small={name} lines={1} />
            </Removed>
          ))}
        </Section>
      )}
      <Section>
        <ListSwitch
          label="Show links on my page"
          value={links.show}
          busy={busy}
          disabled={over}
          onChange={(show) => void links.setShow(show)}
        />
      </Section>
    </Screen>
  );
}

/** Swiped to the left, a link has its way out behind it. */
function Removed({
  link,
  onRemove,
  children,
}: {
  link: Pick<SocialLink, 'platform'>;
  onRemove: () => void;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <Swipeable
      friction={1}
      overshootFriction={8}
      rightThreshold={42}
      renderRightActions={(_, __, swipe) => (
        <View style={styles.behind}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${siteOf(link)}`}
            style={({ pressed }) => [
              styles.remove,
              { backgroundColor: t.dark ? '#d70015' : '#d92d20' },
              pressed ? { opacity: 0.7 } : null,
            ]}
            onPress={() => {
              swipe.close();
              onRemove();
            }}
          >
            <Icon name="trash" color={BRAND.white} size={20} />
          </Pressable>
        </View>
      )}
    >
      <View style={{ backgroundColor: t.card }}>{children}</View>
    </Swipeable>
  );
}

const styles = StyleSheet.create({
  behind: { width: 84, alignItems: 'center', justifyContent: 'center' },
  remove: {
    width: 56,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
