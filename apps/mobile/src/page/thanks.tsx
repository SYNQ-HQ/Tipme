import type { Ref } from 'react';
import { StyleSheet, View } from 'react-native';
import { THANKS_LINE_LIMIT, THANKS_STYLES } from '@tipme/contracts';
import {
  lengthOf,
  useThanks,
} from '@/app/dashboard/settings/sections/use-thanks';
import { PRO } from '@/lib/dashboard-nav';
import { PRESSED } from '~/account/form';
import { CARD, STYLES } from '~/settings/thanks-card';
import { Heart } from '~/ui/heart';
import {
  ListField,
  ListRow,
  ListSwitch,
  Section,
  type InputHandle,
} from '~/ui/list';
import { Chips, Problem } from '~/ui/parts';
import { BRAND, RADIUS, useTheme } from '~/ui/theme';
import { FONT, Txt } from '~/ui/type';
import { EditPage } from './edit';

/** What everyone reads right after they tip, on the card they see it on. */
export function Thanks() {
  const t = useTheme();
  const thanks = useThanks();
  const {
    stored,
    pro,
    keptPro,
    firstName,
    line,
    style,
    signed,
    slip,
    cleaned,
    error,
    cardError,
    busy,
    field,
    edited,
  } = thanks;
  if (!stored) return null;
  const card = CARD[slip?.style ?? 'paper'];
  const violet = card.ground === BRAND.purple;
  return (
    <EditPage
      title="Your thank-you"
      changed={
        cleaned !== (stored.line ?? '') ||
        (pro && (style !== stored.style || signed !== stored.signed))
      }
      busy={busy}
      save={() => thanks.save(PRESSED)}
      testID="edit-thanks"
    >
      <View
        testID="thanks-card"
        accessible
        style={[
          styles.card,
          {
            backgroundColor: card.ground,
            borderColor: t.dark ? '#ffffff33' : '#00000014',
          },
        ]}
      >
        <View style={violet ? styles.halo : null}>
          <Heart mood="glad" size={56} />
        </View>
        <Txt kind="card" center color={card.ink} style={styles.line}>
          {slip?.line ?? `${firstName} got your tip.`}
        </Txt>
        {slip?.signature ? (
          <Txt kind="small" center color={card.ink} style={styles.signed}>
            {slip.signature}
          </Txt>
        ) : null}
      </View>
      {pro && (
        <Chips
          fill
          label="Card style"
          options={STYLES.filter(({ id }) => THANKS_STYLES.includes(id))}
          value={style}
          onChange={(next) => {
            thanks.setStyle(next);
            edited();
          }}
        />
      )}
      {cardError ? (
        <Problem>
          Your page is on Free now, so the card style wasn’t saved. Save again
          to keep your message.
        </Problem>
      ) : null}
      <Section
        foot={error || 'Everyone reads this right after they tip you.'}
        bad={Boolean(error)}
      >
        <ListField
          ref={field as unknown as Ref<InputHandle>}
          label="Message"
          hideLabel
          wrong={Boolean(error)}
          multiline
          placeholder="Thank you for backing my work."
          room={THANKS_LINE_LIMIT - lengthOf(cleaned)}
          value={line}
          onChangeText={(typed) => {
            thanks.setLine(typed);
            edited();
          }}
        />
      </Section>
      {pro ? (
        <Section>
          <ListSwitch
            label={`Sign it “${firstName}”`}
            value={signed}
            onChange={(on) => {
              thanks.setSigned(on);
              edited();
            }}
          />
        </Section>
      ) : (
        <Section
          foot={
            keptPro
              ? 'Your card style and signature are kept for when you’re back on Pro.'
              : null
          }
        >
          <ListRow title="Style and sign it with Pro" href={PRO} />
        </Section>
      )}
    </EditPage>
  );
}

const styles = StyleSheet.create({
  card: {
    alignItems: 'center',
    paddingVertical: 20,
    paddingHorizontal: 22,
    marginBottom: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  halo: { padding: 10, borderRadius: 60, backgroundColor: BRAND.white },
  line: { marginTop: 10, fontFamily: FONT[700], fontWeight: undefined },
  signed: { marginTop: 6, fontFamily: FONT[500], fontWeight: undefined },
});
