import '~/native/boot';
import { fireEvent } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import { useState } from 'react';
import { Text } from 'react-native';
import { CodeBoxes } from '~/account/code-boxes';

// The box of an emailed code, on a page that empties it when the code was wrong.
function Page() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <>
      <CodeBoxes
        value={code}
        busy={busy}
        onChange={(digits) => {
          setCode(digits);
          if (digits.length === 6) setBusy(true);
        }}
      />
      <Text
        onPress={() => {
          setBusy(false);
          setCode('');
        }}
      >
        Wrong code
      </Text>
    </>
  );
}
const field = () => screen.getByLabelText('6-digit code');
const wrong = () => fireEvent.press(screen.getByText('Wrong code'));
const typed = (text: string) => fireEvent.changeText(field(), text);

test('digits typed while a wrong code was being checked never bring it back', async () => {
  await renderRouter({ index: Page }, { initialUrl: '/' });
  await typed('111111');
  // Not taken while it is being checked.
  await typed('1111112');
  expect(field()).toHaveProp('value', '111111');
  await wrong();
  expect(field()).toHaveProp('value', '');
  // The phone still had the old six in its field: what came after them is the new try.
  await typed('11111122');
  expect(field()).toHaveProp('value', '22');
  await typed('223');
  expect(field()).toHaveProp('value', '223');
});

test('the same code again is taken, typed or pasted', async () => {
  await renderRouter({ index: Page }, { initialUrl: '/' });
  await typed('111111');
  await wrong();
  await typed('1');
  await typed('11');
  expect(field()).toHaveProp('value', '11');
  await typed('');
  await typed('111111');
  expect(field()).toHaveProp('value', '111111');
});

test('the phone draws nothing of its own under the figures', async () => {
  await renderRouter({ index: Page }, { initialUrl: '/' });
  expect(field()).toHaveProp('spellCheck', false);
  expect(field()).toHaveProp('autoCorrect', false);
});
