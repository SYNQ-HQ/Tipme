import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import type { GivingCode } from '@/lib/giving/codes';
import { codeGroups, codesTitle } from '@/lib/redesign-giving-lists';
import { useCodeCard } from '~/business/code-card';
import { Columns } from '~/pad/columns';
import { ListRow, Section } from '~/ui/list';
import { Bone, LoadFailed } from '~/ui/parts';
import { PullRow } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { copyLink } from '~/ui/toast';
import { useCodes } from './code-parts';
import { NoCodes, NoneNow } from './no-codes';
import { useVisits } from './page';
import { inGiving, type InGiving } from './place';
import { printPlace } from './places';

const TITLE = 'Codes';

/** One code at a time: for the whole organisation or a branch, and for one purpose or whatever they choose. */
export const GivingCodes = inGiving(TITLE, Drawn, {
  part: 'codes',
  small: false,
});

function Drawn({ organisation }: InGiving) {
  if (organisation.status !== 'verified')
    return (
      <Screen title={TITLE} middle testID="giving-codes">
        <NoCodes organisation={organisation} />
      </Screen>
    );
  return <Codes organisation={organisation} />;
}

function Codes({ organisation }: { organisation: GivingOrganisationDetail }) {
  const { codes, retry } = useCodes(organisation, useVisits());
  const [place, setPlace] = useState('');
  const [purpose, setPurpose] = useState<string | null>(null);
  if (!codes)
    return (
      <Screen title={TITLE} testID="giving-codes">
        {codes === null ? (
          <LoadFailed
            title="Your codes didn’t load"
            body="Check your connection and try again."
            onRetry={async () => retry()}
          />
        ) : (
          <View accessible accessibilityLabel="Loading your codes">
            <Bone height={350} />
          </View>
        )}
      </Screen>
    );
  const groups = codeGroups(codes);
  const group = groups.find(({ main }) => main.path === place) ?? groups[0];
  if (!group)
    return (
      <Screen title={TITLE} middle testID="giving-codes">
        <NoneNow />
      </Screen>
    );
  // The same purpose at another branch, where it has it.
  const chosen = group.purposes.find(({ name }) => name === purpose);
  const code = chosen?.code ?? group.main;
  return (
    <OneCode
      code={code}
      organisation={organisation}
      // Nothing chosen: every one of them.
      count={code === codes[0] ? codes.length : 1}
      retry={retry}
    >
      {[
        groups.length > 1 && (
          <PullRow
            key="branch"
            title="Branch"
            options={groups.map(({ name, main }) => ({
              label: main.branch ? name : 'Every branch',
              on: main === group.main,
              onPress: () => setPlace(main.path),
            }))}
          />
        ),
        group.purposes.length > 0 && (
          <PullRow
            key="for"
            title="For"
            options={[
              {
                label: 'They choose',
                on: !chosen,
                onPress: () => setPurpose(null),
              },
              ...group.purposes.map(({ name }) => ({
                label: name,
                on: name === chosen?.name,
                onPress: () => setPurpose(name),
              })),
            ]}
          />
        ),
      ].filter(Boolean)}
    </OneCode>
  );
}

function OneCode({
  code,
  organisation: { id, name },
  count,
  retry,
  children,
}: {
  code: GivingCode;
  organisation: GivingOrganisationDetail;
  /** How many come out when it is printed from here. */
  count: number;
  retry: () => void;
  children: React.ReactNode[];
}) {
  const what = codesTitle(code);
  const link = `${window.location.origin}${code.path}`;
  const { card, busy, share } = useCodeCard({
    top: 'Scan to give',
    foot: name,
    under: code.branch || code.purpose ? what : undefined,
    url: code.url,
    link,
    label: `Code for ${what}`,
    file: `tipme-give-${code.path.replace(/^\/give\//, '').replace(/\//g, '-')}.png`,
  });
  return (
    <Screen
      title={TITLE}
      columns
      testID="giving-codes"
      reads={[{ reload: async () => retry() }]}
      act={{
        label: 'Share this code',
        icon: 'share',
        disabled: busy,
        onPress: () => void share(),
      }}
    >
      <Columns
        gap={0}
        aside={
          <>
            {children.length > 0 && <Section>{children}</Section>}
            <Section>
              <ListRow
                title="Print codes"
                value={String(count)}
                href={printPlace(id, count === 1 ? code.path : undefined)}
              />
              <ListRow
                title="Copy link"
                ink="link"
                onPress={() => void copyLink(link)}
              />
            </Section>
          </>
        }
      >
        <View style={styles.card}>{card}</View>
      </Columns>
    </Screen>
  );
}

const styles = StyleSheet.create({ card: { marginTop: 4 } });
