import { useEffect, useState } from 'react';
import { PREVIEW_ASKED, PREVIEW_REQUIRED } from '@/lib/preview-expired';
import { apiFetch } from '@/lib/session-client';
import { WEB_ORIGIN } from '~/native/config';
import { Field } from '~/ui/field';
import { Button } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';

type Tried = { ok: true } | { ok: false; words: string };

/**
 * Sends the test copy's password the way its web page does: the website's server answers with a cookie
 * the phone keeps. The API only sees that cookie when the copy shares it with the API's address, so the
 * API is asked again before this is called done.
 */
export async function tryPreviewPassword(password: string): Promise<Tried> {
  let status: number;
  try {
    const sent = await fetch(`${WEB_ORIGIN}/preview-login`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      // Afterwards it leads to the smallest page there is: nothing of it is shown.
      body: new URLSearchParams({
        password,
        next: '/api/version',
      }).toString(),
    });
    status = sent.status;
  } catch {
    return {
      ok: false,
      words: 'We couldn’t reach TipMe. Check your connection and try again.',
    };
  }
  if (status === 429)
    return { ok: false, words: 'Too many tries. Please wait a minute.' };
  if (status === 401)
    return { ok: false, words: 'That password is not right.' };
  if (status >= 400)
    return { ok: false, words: 'That didn’t work. Please try again.' };
  const now = await apiFetch('/v1/plan-fees');
  return !now.ok && now.code === PREVIEW_REQUIRED
    ? {
        ok: false,
        words:
          'The password is right, but this test copy’s server didn’t accept it from the app.',
      }
    : { ok: true };
}

/** A test copy of TipMe asks for its own password first: this sheet takes it, then starts again. */
export function PreviewPassword({ onPassed }: { onPassed: () => void }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    const asked = () => setOpen(true);
    window.addEventListener(PREVIEW_ASKED, asked);
    return () => window.removeEventListener(PREVIEW_ASKED, asked);
  }, []);
  const send = async () => {
    if (busy) return;
    if (!password) return setProblem('Enter the password.');
    setBusy(true);
    setProblem('');
    const tried = await tryPreviewPassword(password);
    setBusy(false);
    if (!tried.ok) return setProblem(tried.words);
    setPassword('');
    setOpen(false);
    onPassed();
  };
  return (
    <Sheet
      open={open}
      onClose={() => setOpen(false)}
      title="TipMe staging"
      busy={busy}
      footer={
        <Button
          label="Open staging"
          full
          busy={busy}
          onPress={() => void send()}
        />
      }
    >
      <Txt color={t.sheetQuiet}>
        Private test copy. All payments and messages are in test mode.
      </Txt>
      <Field
        label="Staging password"
        secureTextEntry
        textContentType="password"
        autoComplete="current-password"
        autoCapitalize="none"
        autoCorrect={false}
        value={password}
        problem={problem}
        onChangeText={(value) => {
          setPassword(value);
          setProblem('');
        }}
        onSubmitEditing={() => void send()}
      />
    </Sheet>
  );
}
