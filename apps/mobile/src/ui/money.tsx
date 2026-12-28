import { StyleSheet } from 'react-native';
import { Text } from 'react-native';
import { useAmountsHidden } from '@/components/dashboard-poster/hidden-amount';
import { formatNaira } from '@/lib/demo-amount';
import { MONEY_FONT, useAround, type Weight } from './type';

/**
 * An amount in kobo as naira, or dots while the person hides amounts (the eye on Home): the real figure is
 * then nowhere on the screen, for eyes or for a screen reader. Always inside a <Txt>.
 */
export function Money({
  minor,
  weight,
}: {
  minor: string | number | bigint;
  weight?: Weight;
}) {
  const hidden = useAmountsHidden();
  return (
    <Figure
      weight={weight}
      text={hidden ? '₦••••' : formatNaira(minor)}
      label={hidden ? 'Amount hidden' : undefined}
    />
  );
}

function Figure({
  text,
  label,
  weight,
}: {
  text: string;
  label?: string;
  weight?: Weight;
}) {
  const around = useAround();
  return (
    <Text
      accessibilityLabel={label}
      style={[
        styles.money,
        { fontFamily: MONEY_FONT[weight ?? around.weight] },
      ]}
    >
      {text}
    </Text>
  );
}

const AMOUNT = /([−-]?(?:₦|NGN\s?)\d[\d,]*(?:\.\d+)?)/;

/** A sentence from the shared words with amounts in it: each is hidden as <Money> hides one. */
export function Sentence({ text }: { text: string }) {
  const hidden = useAmountsHidden();
  return text.split(AMOUNT).map((part, i) =>
    // The odd parts are the amounts.
    i % 2 === 0 ? (
      part
    ) : (
      <Figure
        key={i}
        text={hidden ? '₦••••' : part}
        label={hidden ? 'Amount hidden' : undefined}
      />
    ),
  );
}

/** The same words for a screen reader, where one name stands for a whole control. */
export function useSpoken(): (text: string) => string {
  const hidden = useAmountsHidden();
  return (text) =>
    hidden
      ? text
          .split(AMOUNT)
          .map((part, i) => (i % 2 === 0 ? part : 'amount hidden'))
          .join('')
      : text;
}

const styles = StyleSheet.create({ money: { fontVariant: ['tabular-nums'] } });
