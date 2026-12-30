import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { useOwnerVerification } from '@/app/dashboard/giving/sections/use-verification';
import { setupSteps, type GivingNotice } from '@/lib/redesign-giving';
import { Icon } from '~/ui/icon';
import { Panel, Slip } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { BRAND, useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { Acts, Soft, Strong } from './parts';
import { placeOf } from './places';

/** What stands in the way of taking gifts, or that nothing does: said once, above the list. */
export function GivingNotices({
  notice,
  organisation,
  showing,
  taking,
  onShare,
}: {
  notice: GivingNotice | null;
  organisation: GivingOrganisationDetail;
  /** Purposes people can choose now; null until read. */
  showing: number | null;
  /** Whether the giving page takes gifts now; null until read. */
  taking: boolean | null;
  onShare: () => void;
}) {
  const t = useTheme();
  const owner = organisation.role === 'owner';
  const { name, id } = organisation;
  switch (notice) {
    case null:
      return null;
    case 'paused':
      return (
        <Panel testID="giving-notice">
          <Said title={`TipMe paused ${name}.`}>
            Your page doesn’t take gifts for now.
          </Said>
          <TextButton
            label="Contact TipMe"
            href="/dashboard/help"
            color={t.sheetLink}
          />
        </Panel>
      );
    case 'more':
      return owner ? (
        <OwnersMore organisation={organisation} />
      ) : (
        <Panel title="TipMe needs one more thing" testID="giving-notice">
          <Soft>The owner can see what, and send it.</Soft>
        </Panel>
      );
    case 'setup':
    case 'checking':
      return (
        <Panel
          testID="giving-notice"
          title={
            notice === 'checking'
              ? 'We’re checking your details'
              : 'Before you can take gifts'
          }
        >
          <Setup organisation={organisation} showing={showing} owner={owner} />
        </Panel>
      );
    case 'bank':
      return (
        <Good
          title={`${name} is verified`}
          words={
            taking
              ? 'Add the bank account your gifts are paid out to.'
              : 'Add your bank account to start taking gifts.'
          }
        >
          <Button label="Add it" small href={placeOf(id, 'bank')} />
        </Good>
      );
    case 'naming':
      return (
        <Panel testID="giving-notice">
          <Said title="We’re checking your bank account’s name.">
            Your page takes gifts once that’s done. We’ll tell you here.
          </Said>
        </Panel>
      );
    case 'fresh':
      return (
        <Good
          title="You can take gifts now"
          words="Share your page or print your code."
        >
          <Button label="Share your giving page" small onPress={onShare} />
          <Button
            label="Print your code"
            kind="quiet"
            small
            href={placeOf(id, 'codes')}
          />
        </Good>
      );
  }
}

function Said({ title, children }: { title: string; children: string }) {
  const t = useTheme();
  return (
    <Txt color={t.sheetInk} accessibilityLiveRegion="polite">
      <Txt weight={700} color={t.sheetInk}>
        {title}
      </Txt>{' '}
      {children}
    </Txt>
  );
}

function Good({
  title,
  words,
  children,
}: {
  title: string;
  words: string;
  children: ReactNode;
}) {
  const t = useTheme();
  return (
    <Panel testID="giving-notice">
      <View style={styles.good}>
        <View style={styles.tick}>
          <Icon name="check" color={BRAND.white} size={18} width={3} />
        </View>
        <View style={styles.grow}>
          <Txt kind="strong" color={t.sheetInk}>
            {title}
          </Txt>
          <Txt kind="small" color={t.sheetQuiet}>
            {words}
          </Txt>
        </View>
      </View>
      <Acts>{children}</Acts>
    </Panel>
  );
}

/** Only the owner may read what TipMe asked for. */
function OwnersMore({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  const { view } = useOwnerVerification(organisation, () => {});
  return (
    <Panel title="TipMe needs one more thing" testID="giving-notice">
      {view?.staffNote && <Slip>{view.staffNote}</Slip>}
      <Acts>
        <Button
          label="Send it again"
          kind="purple"
          href={placeOf(organisation.id, 'check')}
        />
      </Acts>
    </Panel>
  );
}

const STEP = {
  purposes: 'Choose what people can give to',
  send: 'Send TipMe your details',
  check: 'TipMe checks them',
  bank: 'Add your bank account',
} as const;

function Setup({
  organisation: { id: organisationId, verification },
  showing,
  owner,
}: {
  organisation: GivingOrganisationDetail;
  showing: number | null;
  owner: boolean;
}) {
  const t = useTheme();
  const small = {
    purposes: showing === null ? '' : `${showing} ready`,
    send: 'Your registered name and number',
    check: 'We may email you a question',
    bank: 'In your registered name',
  };
  return (
    <View style={styles.steps}>
      {setupSteps(verification).map(({ id, state }, i) => (
        <View key={id} style={styles.step}>
          <View
            style={[
              styles.mark,
              {
                backgroundColor: state === 'done' ? BRAND.purple : t.sheetTile,
              },
            ]}
          >
            {state === 'done' ? (
              <Icon name="check" color={BRAND.white} size={14} width={3} />
            ) : (
              <Txt kind="label" weight={700} color={t.sheetInk}>
                {String(i + 1)}
              </Txt>
            )}
          </View>
          <View style={styles.grow}>
            <Txt
              kind="strong"
              color={t.sheetInk}
              accessibilityLabel={
                state === 'done' ? `${STEP[id]}. Done` : undefined
              }
            >
              {STEP[id]}
            </Txt>
            {small[id] !== '' && (
              <Txt kind="tiny" color={t.sheetQuiet}>
                {small[id]}
              </Txt>
            )}
            {id === 'send' &&
              state === 'now' &&
              (owner ? (
                <Button
                  label="Send them"
                  kind="purple"
                  small
                  href={placeOf(organisationId, 'check')}
                  style={styles.send}
                />
              ) : (
                <Strong>Only the owner can send them.</Strong>
              ))}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  good: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  tick: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: BRAND.purple,
  },
  steps: { gap: 14, marginTop: 14 },
  step: { flexDirection: 'row', gap: 12 },
  mark: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  send: { marginTop: 8 },
});
