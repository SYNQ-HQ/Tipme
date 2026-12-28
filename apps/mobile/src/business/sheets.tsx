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
import { Quiet } from '~/withdraw/parts';
import { Problem } from '~/ui/parts';
import { Button } from '~/ui/press';
import { Sheet } from '~/ui/sheet';

export const FAILED = 'That didn’t go through. Please try again.';

type Top = { title: string; busy: boolean };
const Tell = createContext<(top: Top) => void>(() => undefined);

/**
 * One sheet for all a page's changes. A phone can't take one sheet away while it brings up the next, so
 * "Edit" turning into "Close this place?" changes what is in it. What is in it (`Step`) names it, and
 * says when it is busy and must stay.
 */
export function Flow({
  step,
  onClose,
}: {
  /** Null: closed. */
  step: ReactNode;
  onClose: () => void;
}) {
  // Kept while the sheet slides away.
  const [shown, setShown] = useState(step);
  if (step && step !== shown) setShown(step);
  const [top, setTop] = useState<Top>({ title: '', busy: false });
  const open = Boolean(step);
  const said = useRef('');
  useEffect(() => {
    // The sheet reads its own name out as it opens; a step after that is said here.
    if (open && said.current && said.current !== top.title)
      AccessibilityInfo.announceForAccessibility(top.title);
    said.current = open ? top.title : '';
  }, [open, top.title]);
  return (
    <Sheet open={open} onClose={onClose} title={top.title} busy={top.busy}>
      <Tell value={setTop}>{step ?? shown}</Tell>
    </Sheet>
  );
}

export function Step({
  title,
  busy = false,
  children,
}: {
  title: string;
  busy?: boolean;
  children: ReactNode;
}) {
  const tell = use(Tell);
  useLayoutEffect(() => tell({ title, busy }), [tell, title, busy]);
  return children;
}

/** A request the person waits for: one at a time, and why it failed. `run` answers that, or nothing. */
export function useRun() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const under = useRef(false);
  const go = async (run: () => Promise<string | void>) => {
    if (under.current) return;
    under.current = true;
    setBusy(true);
    setProblem('');
    const failed = await run();
    under.current = false;
    setBusy(false);
    if (failed) setProblem(failed);
  };
  return { busy, problem, setProblem, go };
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
      <Quiet>{words}</Quiet>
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

/** The one thing to press, and the way back under it. */
export function SheetActs({
  main,
  other,
  busy = false,
  disabled = false,
  onMain,
  onOther,
}: {
  main: string;
  other?: string;
  busy?: boolean;
  disabled?: boolean;
  onMain: () => void;
  onOther?: () => void;
}) {
  return (
    <>
      <Button
        full
        label={main}
        busy={busy}
        disabled={disabled}
        onPress={onMain}
        style={{ marginTop: 16 }}
      />
      {other && onOther && (
        <Button
          full
          kind="quiet"
          label={other}
          disabled={busy}
          onPress={onOther}
          style={{ marginTop: 8 }}
        />
      )}
    </>
  );
}
