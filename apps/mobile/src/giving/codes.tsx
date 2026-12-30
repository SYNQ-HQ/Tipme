import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { GivingOrganisationDetail } from '@tipme/contracts';
import { printedLink } from '@/lib/business-sign';
import type { GivingCode } from '@/lib/giving/codes';
import { codeGroups, codesTitle } from '@/lib/redesign-giving-lists';
import { Card, Panel, Row } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { copyLink } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Nothing } from './branches';
import { Picture } from './category-icon';
import { Select } from './choose';
import { NoCodes, QrPicture, ShareSign, useCodes } from './code-parts';
import { useVisits } from './page';
import {
  Acts,
  Caption,
  ListPanel,
  ListWait,
  Pairbtns,
  SheetActs,
  Soft,
  useSheet,
} from './parts';
import { printPlace } from './places';

/**
 * The whole organisation's code first, or a branch's, then one for each purpose. Only what givers can choose
 * now has a code.
 */
export function GivingCodes({
  organisation,
}: {
  organisation: GivingOrganisationDetail;
}) {
  if (organisation.status !== 'verified')
    return (
      <Screen title="Codes" testID="giving-codes">
        <NoCodes organisation={organisation} />
      </Screen>
    );
  return <Codes organisation={organisation} />;
}

function Codes({ organisation }: { organisation: GivingOrganisationDetail }) {
  const t = useTheme();
  const { codes, logo, retry } = useCodes(organisation, useVisits());
  const [place, setPlace] = useState('');
  const sheet = useSheet<GivingCode>();
  const groups = codeGroups(codes ?? []);
  const group = groups.find(({ main }) => main.path === place) ?? groups[0];
  if (!codes || !group)
    return (
      <Screen title="Codes" testID="giving-codes">
        {codes ? (
          <Nothing title="No codes now">
            Your branch isn’t open to people who give.
          </Nothing>
        ) : (
          <ListWait
            failed={codes === null}
            label="Loading your codes"
            onRetry={retry}
          />
        )}
      </Screen>
    );
  const { main, purposes } = group;
  const { id, name: whose } = organisation;
  const open = sheet.what;
  return (
    <Screen
      title="Codes"
      testID="giving-codes"
      reads={[{ reload: async () => retry() }]}
    >
      <Button
        label={
          groups.length > 1 ? `Print all ${codes.length}` : 'Print them all'
        }
        icon="print"
        kind="white"
        href={printPlace(id)}
      />
      {groups.length > 1 && (
        <Panel>
          <Select
            label="Codes for"
            options={groups.map(({ name, main: { path } }) => ({
              id: path,
              label: name,
            }))}
            value={main.path}
            onChange={setPlace}
          />
        </Panel>
      )}
      <Card style={styles.main}>
        <QrPicture code={main} side={220} />
        <Txt
          kind="card"
          color={t.cardInk}
          center
          accessibilityRole="header"
          style={styles.title}
        >
          {codesTitle(main)}
        </Txt>
        <Txt kind="small" color={t.cardQuiet} center>
          {main.branch
            ? 'People choose what to give to at this branch.'
            : 'People choose what to give to.'}
        </Txt>
        <Txt weight={700} color={t.cardInk} center selectable>
          {printedLink(main.url)}
        </Txt>
        <Acts middle>
          <ShareSign
            code={main}
            organisation={whose}
            logo={logo}
            kind="white"
            small
          />
          <Button
            label="Print"
            hint={`The code for ${codesTitle(main)}`}
            kind="card"
            small
            href={printPlace(id, main.path)}
          />
        </Acts>
      </Card>
      {purposes.length > 0 && (
        <ListPanel title="For one purpose">
          {purposes.map(({ name, icon, code }, i) => (
            <Row
              key={code.path}
              on="sheet"
              first={i === 0}
              before={icon && <Picture icon={icon} />}
              title={name}
              onPress={() => sheet.show(code)}
            />
          ))}
        </ListPanel>
      )}
      <Caption>Renaming a purpose never breaks a printed code.</Caption>
      <Sheet
        open={sheet.open}
        onClose={sheet.close}
        testID="giving-code-sheet"
        title={open ? (open.purpose ?? codesTitle(open)) : ''}
      >
        {open && (
          <>
            {open.branch && <Soft>{`At ${open.branch}`}</Soft>}
            <View style={styles.one}>
              <QrPicture code={open} side={220} />
              <Txt weight={700} color={t.sheetInk} center selectable>
                {printedLink(open.url)}
              </Txt>
            </View>
            <SheetActs>
              <ShareSign
                code={open}
                organisation={whose}
                logo={logo}
                kind="black"
                full
              />
            </SheetActs>
            <Pairbtns>
              <Button
                label="Print"
                kind="quiet"
                href={printPlace(id, open.path)}
                onPress={sheet.close}
              />
              <Button
                label="Copy link"
                kind="quiet"
                onPress={() =>
                  void copyLink(`${window.location.origin}${open.path}`)
                }
              />
            </Pairbtns>
          </>
        )}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  main: { alignItems: 'center', gap: 6 },
  title: { marginTop: 10 },
  one: { alignItems: 'center', gap: 12, marginTop: 14 },
});
