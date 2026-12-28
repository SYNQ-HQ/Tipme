import type { Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  THANKS_LINE_LIMIT,
  THANKS_STYLES,
  type ThanksStyle,
} from '@tipme/contracts';
import {
  lengthOf,
  type useThanks,
} from '@/app/dashboard/settings/sections/use-thanks';
import { PRO } from '@/lib/dashboard-nav';
import { PRESSED } from '~/account/form';
import { Field, type InputHandle } from '~/ui/field';
import { Chips, Columns, Panel, Problem, SwitchRow } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { BRAND, RADIUS, useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Acts, Soft } from './parts';

const STYLES = [
  { id: 'paper', label: 'Paper' },
  { id: 'violet', label: 'Violet' },
  { id: 'night', label: 'Night' },
] as const satisfies readonly { id: ThanksStyle; label: string }[];
/** The card a supporter gets: its own colours, whatever the app's look is. */
const CARD: Record<ThanksStyle, { ground: string; ink: string }> = {
  paper: { ground: '#f7f4ee', ink: BRAND.black },
  violet: { ground: BRAND.purple, ink: BRAND.white },
  night: { ground: BRAND.black, ink: BRAND.white },
};

/** What everyone reads right after they tip, and how it will look. */
export function SettingsThanks({
  thanks,
}: {
  thanks: ReturnType<typeof useThanks>;
}) {
  const t = useTheme();
  const {
    stored,
    pro,
    keptPro,
    firstName,
    slip,
    cleaned,
    line,
    setLine,
    style,
    setStyle,
    signed,
    setSigned,
    field,
    error,
    cardError,
    busy,
    edited,
    save,
  } = thanks;
  if (!stored) return null;
  const card = CARD[slip?.style ?? 'paper'];
  return (
    <Columns>
      <Panel title="Your thank-you">
        <Soft>Everyone reads this right after they tip you.</Soft>
        <Field
          ref={field as unknown as Ref<InputHandle>}
          label="Message"
          multiline
          placeholder="Thank you for backing my work."
          value={line}
          onChangeText={(typed) => {
            setLine(typed);
            edited();
          }}
          hint={`${lengthOf(cleaned)} of ${THANKS_LINE_LIMIT}. No links.`}
          problem={error}
        />
        {pro ? (
          <>
            <Txt
              kind="small"
              weight={600}
              color={t.sheetInk}
              style={styles.label}
            >
              Card style
            </Txt>
            <Chips
              on="sheet"
              fill
              label="Card style"
              options={STYLES.filter(({ id }) => THANKS_STYLES.includes(id))}
              value={style}
              onChange={(next) => {
                setStyle(next);
                edited();
              }}
            />
            <View style={styles.sign}>
              <SwitchRow
                on="sheet"
                first
                label={`Sign it “${firstName}”`}
                value={signed}
                onChange={(on) => {
                  setSigned(on);
                  edited();
                }}
              />
            </View>
          </>
        ) : (
          <>
            <Soft>
              {keptPro
                ? 'Your card style and signature are kept for when you’re back on Pro.'
                : 'Card styles and your signature come with Pro.'}
            </Soft>
            <TextButton label="See Pro" color={t.sheetLink} href={PRO} />
          </>
        )}
        {cardError ? (
          <Problem>
            Your page is on Free now, so the card style wasn’t saved. Save again
            to keep your message.
          </Problem>
        ) : null}
        <Acts>
          <Button
            label="Save thank-you"
            full
            busy={busy}
            onPress={async () => {
              if (!busy && (await save(PRESSED))) say('Thank-you saved');
            }}
          />
        </Acts>
      </Panel>
      <View
        testID="thanks-card"
        style={[
          styles.card,
          {
            backgroundColor: card.ground,
            borderColor: t.dark ? '#ffffff33' : '#00000014',
          },
        ]}
      >
        <Txt kind="small" color={card.ink}>
          What supporters see
        </Txt>
        <Txt kind="lead" color={card.ink} style={styles.line}>
          {slip?.line ?? `${firstName} got your tip.`}
        </Txt>
        {slip?.signature && (
          <Txt weight={700} color={card.ink} style={styles.line}>
            {slip.signature}
          </Txt>
        )}
        {!slip && (
          <Txt kind="small" color={card.ink} style={styles.line}>
            Without a message, they only see this line.
          </Txt>
        )}
      </View>
    </Columns>
  );
}

const styles = StyleSheet.create({
  label: { marginTop: 14, marginBottom: 6 },
  sign: { marginTop: 6 },
  card: {
    padding: 22,
    borderWidth: 1,
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  line: { marginTop: 8 },
});
