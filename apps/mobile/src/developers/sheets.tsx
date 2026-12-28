import {
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AccessibilityInfo } from 'react-native';
import type { EmailCode } from '@/components/dashboard-redesign/dev-parts';
import { useRevealHold } from '@/components/dashboard-poster/developers/parts';
import { maskEmail } from '@/lib/developers/developer-words';
import { SheetActs, useRun } from '~/business/sheets';
import type { InputHandle } from '~/ui/field';
import { Problem, Slip } from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { Sheet } from '~/ui/sheet';
import { useTheme } from '~/ui/theme';
import { DigitsField } from '~/withdraw/digits-field';
import { Said } from '~/withdraw/parts';
import { Acts, Copyable, Soft } from './parts';

type Top = {
  title: string;
  busy: boolean;
  /** Set: only the sheet's own buttons leave it, and any other way out calls this. */
  onHeld: (() => void) | null;
};
const Tell = createContext<(top: Top) => void>(() => undefined);
const SHUT: Top = { title: '', busy: false, onHeld: null };

/**
 * One sheet for all a page's changes, as Business has: a phone can't take one sheet away while it brings
 * up the next. This one can also be held, and lets go of what was in it once it has slid away, because
 * that may be a key or a secret.
 */
export function Flow({
  step,
  onClose,
}: {
  /** Null: closed. */
  step: ReactNode;
  onClose: () => void;
}) {
  const [shown, setShown] = useState(step);
  if (step && step !== shown) setShown(step);
  const [top, setTop] = useState(SHUT);
  const open = Boolean(step);
  useEffect(() => {
    if (open) return;
    const timer = setTimeout(() => setShown(null), 450);
    return () => clearTimeout(timer);
  }, [open]);
  const said = useRef('');
  useEffect(() => {
    // The sheet reads its own name out as it opens; a step after that is said here.
    if (open && said.current && said.current !== top.title)
      AccessibilityInfo.announceForAccessibility(top.title);
    said.current = open ? top.title : '';
  }, [open, top.title]);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={top.title}
      busy={top.busy}
      held={top.onHeld !== null}
      onHeldDismiss={top.onHeld ?? undefined}
      testID="developers-sheet"
    >
      <Tell value={setTop}>{step ?? shown}</Tell>
    </Sheet>
  );
}

export function Step({
  title,
  busy = false,
  held = false,
  onHeldDismiss,
  children,
}: {
  title: string;
  busy?: boolean;
  held?: boolean;
  onHeldDismiss?: () => void;
  children: ReactNode;
}) {
  const tell = use(Tell);
  const dismiss = useRef(onHeldDismiss);
  useEffect(() => {
    dismiss.current = onHeldDismiss;
  });
  useLayoutEffect(
    () =>
      tell({ title, busy, onHeld: held ? () => dismiss.current?.() : null }),
    [tell, title, busy, held],
  );
  return children;
}

/** A question before something that can't be put back. */
export function Ask({
  title,
  words,
  yes,
  no,
  run,
  onClose,
}: {
  title: string;
  words: string;
  yes: string;
  no: string;
  run: () => Promise<string | void>;
  onClose: () => void;
}) {
  const { busy, problem, go } = useRun();
  return (
    <Step title={title} busy={busy}>
      <Soft>{words}</Soft>
      <Problem>{problem}</Problem>
      <SheetActs
        main={yes}
        other={no}
        busy={busy}
        onMain={() => void go(run)}
        onOther={onClose}
      />
    </Step>
  );
}

export type Once = {
  title: string;
  what: 'key' | 'secret';
  value: string;
  after?: string;
  /** Where to read what it's for. */
  guide?: { label: string; href: string };
};

/**
 * A key or secret shown this once: the sheet stays until it is copied, and any other way out asks
 * first. It lives only here, in the answer that made it.
 */
export function OnceStep({ once, onDone }: { once: Once; onDone: () => void }) {
  const t = useTheme();
  const { sheet, reveal } = useRevealHold(once.value);
  return (
    <Step title={once.title} {...sheet}>
      <Soft>You won’t see it again.</Soft>
      <Copyable
        wrap
        text={once.value}
        label={`Copy ${once.what}`}
        share="Share"
        testID="dev-once-value"
        onCopied={reveal.onCopied}
      />
      {once.after && <Soft kind="small">{once.after}</Soft>}
      {once.guide && <TextButton {...once.guide} color={t.sheetLink} />}
      {reveal.asking ? (
        <>
          <Slip title="Close without copying?">
            {`You won’t see this ${once.what} again.`}
          </Slip>
          <Acts>
            <Button
              small
              kind="black"
              label="Keep it open"
              onPress={reveal.onKeepOpen}
            />
            <Button small kind="quiet" label="Close anyway" onPress={onDone} />
          </Acts>
        </>
      ) : (
        <SheetActs
          main="I’ve saved it"
          onMain={reveal.held ? reveal.onAsk : onDone}
        />
      )}
    </Step>
  );
}

/** The code emailed before anything live is made. */
export function EmailCodeStep({
  code,
  yes,
  busy,
  onSubmit,
}: {
  code: EmailCode;
  /** What the button does: "Make the key". */
  yes: string;
  busy: boolean;
  onSubmit: () => void;
}) {
  const t = useTheme();
  const input = useRef<InputHandle>(null);
  useEffect(() => {
    const timer = setTimeout(() => input.current?.focus(), 350);
    return () => clearTimeout(timer);
  }, []);
  const submit = () => {
    if (busy) return;
    if (code.ready()) onSubmit();
    else input.current?.focus();
  };
  return (
    <Step title="Check your email" busy={busy}>
      <Soft>{`We sent a code to ${maskEmail(code.email)}.`}</Soft>
      <DigitsField
        label="The 6-digit code"
        length={6}
        value={code.code}
        onChange={code.type}
        onSubmit={submit}
        problem={code.problem}
        ref={input}
      />
      <SheetActs
        main={yes}
        other="Send a new code"
        busy={busy}
        onMain={submit}
        onOther={() => void code.again()}
      />
      <Said text={code.said} color={t.sheetQuiet} />
    </Step>
  );
}
