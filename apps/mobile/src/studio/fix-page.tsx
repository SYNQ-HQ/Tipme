import { useRouter } from 'expo-router';
import type { StudioBlock } from '@tipme/contracts';
import { fixTarget, type FixField } from '@/app/dashboard/studio/blocks-model';
import {
  fixesInput,
  fixesLinks,
  fixesNow,
} from '@/app/dashboard/studio/studio-editor-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { PRO } from '@/lib/dashboard-nav';
import { followHref } from '~/native/links';
import { Icon } from '~/ui/icon';
import { ListRow, Section } from '~/ui/list';
import { buzz } from '~/ui/press';
import { Pull } from '~/ui/pull';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { issueKey } from './check';

/** What stops Publish. Each says what is wrong, and opens what puts it right. */
export function FixPage({
  editor,
  onStyles,
  onBlock,
}: {
  editor: StudioEditorModel;
  onStyles: () => void;
  onBlock: (block: StudioBlock, field: FixField) => void;
}) {
  const t = useTheme();
  const router = useRouter();
  const { studio, draft } = editor;
  const { issues, notices } = studio.check;
  return (
    <Screen testID="studio-fix">
      <Section inset="icon">
        {issues.map((issue) => (
          <Pull
            key={issueKey(issue)}
            groups={[
              [
                ...fixesNow(issue).map((fix) => ({
                  label: fix.label,
                  onPress: () => {
                    buzz.done();
                    studio.fix(issue, fix.id);
                  },
                })),
                ...fixesInput(issue).map((fix) => ({
                  label: fix.label,
                  onPress: () => {
                    if (fix.id === 'choose-free-style') {
                      onStyles();
                      return;
                    }
                    const to = fixTarget(issue, fix.id);
                    const block = draft.blocks.find(
                      (one) => one.id === to?.block,
                    );
                    if (to && block) onBlock(block, to.field);
                  },
                })),
                ...fixesLinks(issue).map((fix) => ({
                  label: fix.label,
                  onPress: () => followHref(router, PRO),
                })),
              ],
            ]}
          >
            <ListRow
              title={issue.message}
              small={issue.detail}
              before={<Icon name="warn" color={t.bad} size={22} />}
              chev
              role="button"
            />
          </Pull>
        ))}
      </Section>
      {notices.length > 0 && (
        <Section name="Good to know">
          {notices.map(({ message }) => (
            <ListRow key={message} title={message} />
          ))}
        </Section>
      )}
    </Screen>
  );
}
