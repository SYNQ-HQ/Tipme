import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { PRO_LINK_LIMIT, SOCIAL_PLATFORM_KEYS } from '@tipme/contracts';
import { PRO } from '@/lib/dashboard-nav';
import { bareLink } from '@/lib/redesign-settings';
import { Field, type InputHandle } from '~/ui/field';
import { Icon } from '~/ui/icon';
import { Problem, Slip, SwitchRow } from '~/ui/parts';
import { Button, IconButton, Press } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { TAP, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import type { Job } from './about-sheet';
import { Acts, Line, Soft, Under } from './parts';
import {
  siteOf as label,
  useLinks,
} from '@/components/dashboard-redesign/use-links';

/** The page's links. */
export function Links({ open, onClose }: Job) {
  const links = useLinks(say);
  const { rows, limit, pro, over, busy, problem, kept } = links;
  const [typed, setTyped] = useState('');
  const field = useRef<InputHandle>(null);
  const add = async () => {
    if (!typed.trim() || busy) return;
    if (await links.add(typed)) setTyped('');
    else field.current?.focus();
  };
  return (
    <Sheet
      open={open}
      title="Links"
      busy={busy}
      onClose={onClose}
      testID="links-sheet"
    >
      <Soft>{`Where else people can find you. ${rows.length} of ${limit}.`}</Soft>
      {over && (
        <Slip>{`Your page shows up to ${limit}. Remove ${rows.length - limit} to change the others.`}</Slip>
      )}
      <View accessibilityLabel="Your links, in order">
        {rows.map((row, index) => (
          <Line
            key={row.url}
            first={index === 0}
            title={label(row)}
            small={[bareLink(row.url)]}
          >
            {pro && !over && (
              <>
                <IconButton
                  plain
                  on="sheet"
                  icon="star"
                  label={`Make ${label(row)} the big one`}
                  selected={row.featured}
                  {...(row.featured ? { color: '#7a32f9' } : {})}
                  onPress={() => void links.feature(row)}
                />
                <Up
                  label={`Move ${label(row)} up`}
                  disabled={index === 0}
                  onPress={() => void links.move(row, -1)}
                />
              </>
            )}
            <IconButton
              plain
              on="sheet"
              icon="x"
              label={`Remove ${label(row)}`}
              onPress={() => void links.remove(row)}
            />
          </Line>
        ))}
      </View>
      {kept.length > 0 && (
        <>
          <Under>Kept from Pro</Under>
          <Soft>These come back with Pro.</Soft>
          {kept.map(({ link, name, remove }, index) => (
            <Line
              key={link.url}
              first={index === 0}
              title={label(link)}
              small={[`${name}. Not shown`]}
            >
              <IconButton
                plain
                on="sheet"
                icon="x"
                label={`Remove ${label(link)}`}
                onPress={() => void remove()}
              />
            </Line>
          ))}
        </>
      )}
      {rows.length < limit ? (
        <>
          <Field
            ref={field}
            label="Add a link"
            placeholder="instagram.com/yourname"
            keyboardType="url"
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect={false}
            maxLength={200}
            returnKeyType="done"
            submitBehavior="submit"
            value={typed}
            onChangeText={(value) => {
              setTyped(value);
              links.clear();
            }}
            onSubmitEditing={() => void add()}
            hint={
              pro
                ? `Any of ${SOCIAL_PLATFORM_KEYS.length - 1} sites, or your own website.`
                : 'Instagram, TikTok, YouTube and more. Your own website comes with Pro.'
            }
            problem={problem}
          />
          <Acts>
            <Button
              label="Add link"
              full
              busy={busy}
              disabled={!typed.trim()}
              onPress={() => void add()}
            />
          </Acts>
        </>
      ) : (
        <>
          <Problem>{problem}</Problem>
          {!pro && (
            <Acts>
              <Button
                label={`Add up to ${PRO_LINK_LIMIT} with Pro`}
                full
                href={PRO}
                onPress={onClose}
              />
            </Acts>
          )}
        </>
      )}
      <SwitchRow
        on="sheet"
        first
        label="Show my links on my page"
        value={links.show}
        busy={busy}
        disabled={over}
        onChange={(show) => void links.setShow(show)}
      />
    </Sheet>
  );
}

/** The kit's round button has no arrow pointing up, and can't be off. */
function Up({
  label: name,
  disabled,
  onPress,
}: {
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const t = useTheme();
  return (
    <Press
      accessibilityLabel={name}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.up, disabled ? styles.off : null]}
    >
      <Icon name="chev" color={t.sheetInk} />
    </Press>
  );
}

const styles = StyleSheet.create({
  up: {
    width: TAP,
    height: TAP,
    alignItems: 'center',
    justifyContent: 'center',
    transform: [{ rotate: '-90deg' }],
  },
  off: { opacity: 0.35 },
});
