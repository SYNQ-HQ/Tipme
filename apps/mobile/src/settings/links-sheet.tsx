import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  detectPlatform,
  isAdultPlatform,
  linkHandle,
  PRO_LINK_LIMIT,
  SOCIAL_PLATFORM_KEYS,
  SOCIAL_PLATFORMS,
  socialLinkProblem,
  type SocialPlatform,
} from '@tipme/contracts';
import { useRecipient } from '@/components/account/recipient-context';
import { PRO } from '@/lib/dashboard-nav';
import {
  addRow,
  editorFrom,
  hiddenStatus,
  moveRow,
  rowProblems,
  toggleFeatured,
  type LinkRow,
} from '@/lib/link-editor';
import { bareLink, wholeLink } from '@/lib/redesign-settings';
import { saveLinks } from '@/lib/save-links';
import { Field, type InputHandle } from '~/ui/field';
import { Icon } from '~/ui/icon';
import { Problem, Slip, SwitchRow } from '~/ui/parts';
import { Button, IconButton, Press } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { TAP, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import type { Job } from './about-sheet';
import { Acts, Line, Soft, Under } from './parts';

const PRO_LINKS = `Up to ${PRO_LINK_LIMIT} links, more sites, a big one and your own order come with Pro.`;
const label = ({ platform }: { platform: SocialPlatform }) =>
  SOCIAL_PLATFORMS[platform].label;

/** The page's links. Each change is saved as it is made; the server checks every one again. */
export function Links({ open, onClose }: Job) {
  const { profile, setProfile } = useRecipient();
  const { rows, hidden, plan, legacy, limit, sites } = editorFrom(profile);
  const pro = plan === 'pro';
  const [typed, setTyped] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const field = useRef<InputHandle>(null);
  const over = rows.length > limit;

  /** True when saved. A list that is too long can only get shorter, one link at a time. */
  const save = async (
    next: LinkRow[],
    done: string,
    also: { show?: boolean; kept?: typeof hidden } = {},
  ) => {
    if (busy) return false;
    setBusy(true);
    setProblem('');
    const result = await saveLinks({
      legacy,
      plan,
      rows: next,
      show: also.show ?? profile.socialsPublic,
      kept: also.kept ?? hidden,
    });
    setBusy(false);
    if (result.ok) {
      setProfile(result.data);
      say(done);
      return true;
    }
    setProblem(
      result.code === 'SOCIAL_LINKS_PRO_REQUIRED'
        ? PRO_LINKS
        : result.code === 'SOCIAL_LINK_UNAVAILABLE'
          ? 'OnlyFans and Fansly links can’t be added right now.'
          : (result.fields?.length ?? 0) > 0
            ? 'Check that link, then try again.'
            : 'We couldn’t save that. Please try again.',
    );
    return false;
  };
  const refuse = (words: string) => {
    setProblem(words);
    field.current?.focus();
  };
  const add = async () => {
    if (!typed.trim()) return;
    const url = wholeLink(typed);
    const platform = detectPlatform(url);
    if (!platform)
      return refuse(
        socialLinkProblem('website', url) === 'link_page'
          ? 'Link pages and short links aren’t supported. Add each site on its own.'
          : 'Paste the full link from the app or site.',
      );
    const site = SOCIAL_PLATFORMS[platform].label;
    if (!sites.includes(platform))
      return refuse(
        legacy
          ? 'For a moment only Facebook, Instagram and X links can be saved.'
          : profile.adultLinks === false && isAdultPlatform(platform)
            ? 'OnlyFans and Fansly links can’t be added right now.'
            : platform === 'website'
              ? 'Your own website comes with Pro.'
              : `${site} links come with Pro.`,
      );
    const next = addRow(rows, platform, plan, url);
    const added = next.find((row) => !rows.includes(row));
    const wrong = added && rowProblems(next, plan)[added.id];
    if (wrong) return refuse(wrong);
    if (await save(next, `${site} added`)) setTyped('');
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
                  onPress={() =>
                    void save(
                      toggleFeatured(rows, index),
                      row.featured
                        ? `${label(row)} is no longer the big one`
                        : `${label(row)} is the big one`,
                    )
                  }
                />
                <Up
                  label={`Move ${label(row)} up`}
                  disabled={index === 0}
                  onPress={() =>
                    void save(
                      moveRow(rows, index, -1),
                      `${label(row)} moved up`,
                    )
                  }
                />
              </>
            )}
            <IconButton
              plain
              on="sheet"
              icon="x"
              label={`Remove ${label(row)}`}
              onPress={() =>
                void save(
                  rows.filter((_, i) => i !== index),
                  `${label(row)} removed`,
                )
              }
            />
          </Line>
        ))}
      </View>
      {hidden.length > 0 && (
        <>
          <Under>Kept from Pro</Under>
          <Soft>These come back with Pro.</Soft>
          {hiddenStatus(profile.links ?? [], rows, hidden).map(
            ({ link }, index) => (
              <Line
                key={link.url}
                first={index === 0}
                title={label(link)}
                small={[`${linkHandle(link) ?? bareLink(link.url)}. Not shown`]}
              >
                <IconButton
                  plain
                  on="sheet"
                  icon="x"
                  label={`Remove ${label(link)}`}
                  onPress={() =>
                    void save(rows, `${label(link)} removed`, {
                      kept: hidden.filter((other) => other !== link),
                    })
                  }
                />
              </Line>
            ),
          )}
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
              setProblem('');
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
        value={profile.socialsPublic}
        busy={busy}
        disabled={over}
        onChange={(show) =>
          void save(rows, show ? 'Your links show' : 'Your links are hidden', {
            show,
          })
        }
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
