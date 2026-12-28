import { usePathname } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { GIVING_COPY } from '@tipme/contracts/copy';
import { API_ORIGIN, businessLogoSource } from '@/lib/avatar-source';
import { givingImageSource } from '@/lib/giving/image-source';
import { WHATS_NEW } from '@/lib/dashboard-nav';
import { currentHat, hatHref, type Hat } from '@/lib/hats';
import { hatWords, menuLinks } from '@/lib/redesign-menu';
import { Avatar, Logo } from '~/ui/avatar';
import { Icon } from '~/ui/icon';
import { Card, Dot, Problem, Row, Slip } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { useShell, type Shell } from './session';
import { TopRow } from './top';

const keyOf = (hat: Hat) =>
  hat.kind === 'page'
    ? 'page'
    : hat.kind === 'work'
      ? `work-${hat.memberId}`
      : hat.kind === 'giving'
        ? `giving-${hat.organisationId}`
        : `business-${hat.businessId}`;

/**
 * The account menu as the bar's last page: the person's page, businesses, organisations and workplaces
 * first, then every page the bar lacks, then Add a business and Sign out (account-menu.tsx on the web).
 */
export function More() {
  const t = useTheme();
  const shell = useShell();
  const here = currentHat([...shell.hats], usePathname(), '');
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const [unheard, setUnheard] = useState(false);
  const leave = async () => {
    setBusy(true);
    setUnheard(false);
    if (await shell.signOut()) return;
    setBusy(false);
    setUnheard(true);
  };
  return (
    <Screen
      root
      // The first page of a login with no tip page, so the logo and the bell are here for them.
      top={shell.profile ? undefined : <TopRow />}
      title="More"
      testID="more"
    >
      {shell.test && (
        <Card>
          <Txt kind="strong" color={t.cardInk}>
            {shell.test.label}
          </Txt>
          {shell.test.sentence && (
            <Txt kind="tiny" color={t.cardQuiet}>
              {shell.test.sentence}
            </Txt>
          )}
        </Card>
      )}
      <Card label="Your places">
        {shell.hats.map((hat, i) => (
          <Place
            key={keyOf(hat)}
            hat={hat}
            shell={shell}
            first={i === 0}
            current={hat === here}
          />
        ))}
        {!shell.profile && (
          <Row
            first={shell.hats.length === 0}
            before={<Icon name="plus" color={t.cardInk} />}
            title="Turn on your own page"
            small="Get tips yourself, with this same sign-in"
            href="/dashboard/settings/own-page"
          />
        )}
      </Card>
      <Card label="More pages">
        {menuLinks(shell.more, shell.hats).map((link, i) => (
          <Row
            key={link.href}
            first={i === 0}
            title={link.label}
            href={link.href}
            after={
              shell.needsFix.has(link.href) ? (
                <Dot label="needs your attention" color={t.link} />
              ) : link.href === WHATS_NEW && shell.newUpdates ? (
                <Dot label="something new" color={t.link} />
              ) : null
            }
          />
        ))}
      </Card>
      <View
        style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}
      >
        {shell.canAddBusiness && (
          <Button
            label="Add a business"
            kind="ground"
            small
            href="/dashboard/business/apply"
          />
        )}
        {shell.giving && (
          <Button
            label={GIVING_COPY.setup.hatAdd}
            kind="ground"
            small
            href="/dashboard/giving/register"
          />
        )}
        <Button
          label="Sign out"
          kind="ground"
          small
          onPress={() => {
            setUnheard(false);
            setLeaving(true);
          }}
        />
      </View>
      <Sheet open={leaving} onClose={() => setLeaving(false)} title="Sign out?">
        <Slip>Your page stays live and tips still reach you.</Slip>
        <View style={{ gap: 8, marginTop: 8 }}>
          <Problem>
            {unheard
              ? 'We couldn’t sign you out. Check your connection and try again.'
              : null}
          </Problem>
          <Button
            label="Sign out"
            full
            busy={busy}
            onPress={() => void leave()}
          />
          <Button
            label="Stay signed in"
            kind="quiet"
            full
            onPress={() => setLeaving(false)}
          />
        </View>
      </Sheet>
    </Screen>
  );
}

function Place({
  hat,
  shell,
  first,
  current,
}: {
  hat: Hat;
  shell: Shell;
  first: boolean;
  current: boolean;
}) {
  const t = useTheme();
  const { profile } = shell;
  const name =
    hat.kind === 'page'
      ? (profile?.displayName ?? `@${hat.handle}`)
      : hat.kind === 'work'
        ? hat.businessName
        : hat.name;
  return (
    <Row
      first={first}
      lines={1}
      before={
        hat.kind === 'page' ? (
          <Avatar
            who={{ name, avatarPath: profile?.avatarPath ?? null }}
            size={44}
          />
        ) : (
          <Logo
            name={name}
            src={
              hat.kind === 'giving'
                ? givingImageSource(hat.logoPath, API_ORIGIN)
                : businessLogoSource(hat.logoPath, API_ORIGIN)
            }
          />
        )
      }
      title={name}
      small={hatWords(hat, profile?.plan === 'pro')}
      href={hatHref(hat)}
      end={current ? <Icon name="check" color={t.cardInk} /> : undefined}
      label={`${name}. ${hatWords(hat, profile?.plan === 'pro')}${current ? ', you’re here' : ''}`}
    />
  );
}
