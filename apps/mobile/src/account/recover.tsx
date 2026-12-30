import { useRecoverFlow } from '@/app/recover/use-recover-flow';
import { recoverFace } from '@/lib/join-face';
import { recoverMoment } from '@/lib/recover-words';
import { Field } from '~/ui/field';
import { Button, TextButton } from '~/ui/press';
import { useTheme } from '~/ui/theme';
import { Txt } from '~/ui/type';
import { CodeField } from './email-code';
import { PRESSED } from './form';
import {
  JoinActs,
  JoinCard,
  JoinHint,
  JoinLede,
  JoinSwitch,
  JoinTitle,
} from './join';

const SUPPORT = 'support@usetipme.xyz';
const EMAIL = {
  keyboardType: 'email-address',
  textContentType: 'emailAddress',
  autoComplete: 'email',
  autoCapitalize: 'none',
  autoCorrect: false,
} as const;

/** Moving an account to a new email. The first answer never says whether the email has an account. */
export function Recover() {
  const t = useTheme();
  const flow = useRecoverFlow();
  const { step, busy, error, codeError, fromStaff } = flow;
  const peek = recoverFace({ step, busy, error: error || codeError });
  const back = <JoinSwitch label="Back to sign in" href="/sign-in" />;

  if (step === 'scheduled')
    return (
      <JoinCard inside="busy">
        <JoinTitle center>Your account moves in 24 hours</JoinTitle>
        <JoinLede center>
          {`From ${recoverMoment(flow.effectiveAt)}, sign in with your new email. We’ve told your old address too, in case this wasn’t you.`}
        </JoinLede>
        {back}
      </JoinCard>
    );
  if (step === 'email')
    return (
      <JoinCard peek={peek}>
        <JoinTitle>Can’t get into your email?</JoinTitle>
        <JoinLede>
          We’ll send a code to your recovery email, so you can move your account
          to a new address.
        </JoinLede>
        <Field
          {...EMAIL}
          label="Your sign-in email"
          hint="The one you can’t get into."
          problem={error}
          placeholder="you@example.com"
          value={flow.email}
          onChangeText={flow.setEmail}
          onSubmitEditing={() => void flow.start(PRESSED)}
        />
        <JoinActs>
          <Button
            label={busy ? 'Sending' : 'Send recovery code'}
            kind="purple"
            full
            busy={busy}
            onPress={() => void flow.start(PRESSED)}
          />
        </JoinActs>
        <Txt
          kind="card"
          color={t.sheetInk}
          accessibilityRole="header"
          style={{ marginTop: 20 }}
        >
          No recovery email?
        </Txt>
        <Txt color={t.sheetQuiet}>Write to us and we’ll check it’s you.</Txt>
        <TextButton
          label={SUPPORT}
          href={`mailto:${SUPPORT}`}
          color={t.sheetInk}
        />
        <TextButton
          label="I have a code from support"
          color={t.sheetInk}
          onPress={flow.fromSupport}
        />
        {back}
      </JoinCard>
    );
  if (step === 'code')
    return (
      <JoinCard peek={peek}>
        <JoinTitle>Check your recovery email</JoinTitle>
        <JoinLede>
          If that email matches an account, a code is on its way to its recovery
          email. It lasts 10 minutes.
        </JoinLede>
        <CodeField
          label="6-digit code"
          value={flow.recoveryCode}
          onChange={flow.setRecoveryCode}
          problem={codeError}
        />
        <Field
          {...EMAIL}
          label="Your new sign-in email"
          problem={error}
          placeholder="you@example.com"
          value={flow.newEmail}
          onChangeText={flow.setNewEmail}
        />
        <JoinActs>
          <Button
            label={busy ? 'Sending' : 'Send a code to my new email'}
            kind="purple"
            full
            busy={busy}
            onPress={() => void flow.propose(PRESSED)}
          />
          <JoinHint>
            Nothing arrived? You may have asked too many times. Try again in an
            hour.
          </JoinHint>
        </JoinActs>
      </JoinCard>
    );
  return (
    <JoinCard peek={peek}>
      <JoinTitle>
        {fromStaff ? 'Enter the code from support' : 'Check your new email'}
      </JoinTitle>
      {fromStaff && (
        <>
          <Field
            {...EMAIL}
            label="Your old sign-in email"
            value={flow.email}
            onChangeText={flow.setEmail}
          />
          <Field
            {...EMAIL}
            label="Your new sign-in email"
            value={flow.newEmail}
            onChangeText={flow.setNewEmail}
          />
        </>
      )}
      <CodeField
        label="Code sent to your new email"
        value={flow.newCode}
        onChange={flow.setNewCode}
        problem={error}
      />
      <JoinActs>
        {fromStaff && (
          <JoinHint>
            Codes last 10 minutes. If yours has run out, ask support for a new
            one.
          </JoinHint>
        )}
        <Button
          label={busy ? 'Moving your account' : 'Move my account'}
          kind="purple"
          full
          busy={busy}
          onPress={() => void flow.confirm(PRESSED)}
        />
      </JoinActs>
    </JoinCard>
  );
}
