import type { ReactNode } from 'react';
import { CodeBoxes } from '~/account/code-boxes';
import { UnderCode, useSixDigits } from '~/account/pieces';
import type { FlowPage } from '~/shell/flow';
import { Screen } from '~/ui/screen';
import { Lead } from '~/withdraw/page';

/** A code's own page: checked as soon as its six digits are there. */
export const codePage = ({
  key,
  title,
  busy,
  ...code
}: { key: string; title: string } & CodeProps): FlowPage => ({
  key,
  title,
  small: true,
  held: busy,
  body: <CodeBody busy={busy} {...code} />,
});

interface CodeProps {
  /** Which code it is, when there are two. */
  label?: string;
  lead: ReactNode;
  value: string;
  onChange: (digits: string) => void;
  /** All six are there. */
  onFull: () => void;
  problem: string;
  busy: boolean;
  onAgain: () => void;
}
function CodeBody({
  label,
  lead,
  value,
  onChange,
  onFull,
  problem,
  busy,
  onAgain,
}: CodeProps) {
  useSixDigits(value, onFull);
  return (
    <Screen>
      <Lead>{lead}</Lead>
      <CodeBoxes
        label={label}
        value={value}
        busy={busy}
        refused={problem !== ''}
        onChange={onChange}
      />
      <UnderCode problem={problem} busy={busy} onAgain={onAgain} />
    </Screen>
  );
}
