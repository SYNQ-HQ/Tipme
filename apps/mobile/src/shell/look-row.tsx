import { useState } from 'react';
import { ownDevice } from '~/pad/room';
import { PullRow } from '~/ui/pull';
import { chooseLook, lookNow, type Look } from './look';

/** Light or dark, in Account (the board, batch 44). */
export function LookRow() {
  const [look, setLook] = useState(lookNow);
  const option = (label: string, one: Look) => ({
    label,
    on: look === one,
    onPress: () => {
      chooseLook(one);
      setLook(one);
    },
  });
  return (
    <PullRow
      icon="look"
      title="Look"
      options={[
        option(`Same as ${ownDevice()}`, 'auto'),
        option('Light', 'light'),
        option('Dark', 'dark'),
      ]}
    />
  );
}
