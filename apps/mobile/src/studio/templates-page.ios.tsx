import { useEffect } from 'react';
import { Alert } from 'react-native';
import { TEMPLATE_COPY } from '@tipme/contracts';
import {
  shownTemplate,
  TEMPLATE_UI,
  templateCards,
} from '@/app/dashboard/studio/template-model';
import type { StudioEditorModel } from '@/app/dashboard/studio/use-studio-editor';
import { ListRow, Section } from '~/ui/list';
import { Screen } from '~/ui/screen';

/** What a template changes, said before it does. */
export function askTemplate({
  name,
  free,
  no,
  onNo,
  onYes,
}: {
  name: string;
  /** Free can look, and nothing is saved. */
  free: boolean;
  no: string;
  onNo?: () => void;
  onYes: () => void;
}): void {
  Alert.alert(
    TEMPLATE_UI.confirmTitle(name),
    `It changes your style, colour and cover. Your words and photos stay.${free ? ' Templates come with Pro: you can look, but it won’t be saved.' : ''}`,
    [
      { text: no, style: 'cancel', onPress: onNo },
      {
        text: free ? 'Try it' : 'Use it',
        isPreferred: true,
        onPress: onYes,
      },
    ],
  );
}

export function TemplatesPage({
  editor,
  onUsed,
}: {
  editor: StudioEditorModel;
  /** Back to the page above, where it shows. */
  onUsed: () => void;
}) {
  const { draft, plan, studio, preloadTemplateSheets } = editor;
  const free = plan !== 'pro';
  const shown = shownTemplate(draft);
  useEffect(() => {
    preloadTemplateSheets();
  }, [preloadTemplateSheets]);
  return (
    <Screen testID="studio-templates">
      <Section foot={free ? 'Templates come with Pro.' : undefined}>
        {templateCards().map((one) => (
          <ListRow
            key={one.id}
            title={one.name}
            small={one.description}
            value={shown?.id === one.id ? 'In use' : undefined}
            chev
            label={`${one.name}. ${one.description}${shown?.id === one.id ? '. In use' : ''}`}
            onPress={() =>
              askTemplate({
                name: one.name,
                free,
                no: 'Cancel',
                onYes: () => {
                  studio.applyTemplate(one.id);
                  onUsed();
                },
              })
            }
          />
        ))}
      </Section>
      {draft.template && (
        <Section>
          <ListRow
            title={`Stop using ${TEMPLATE_COPY.name[draft.template]}`}
            ink="link"
            onPress={() => {
              studio.applyTemplate(null);
              onUsed();
            }}
          />
        </Section>
      )}
    </Screen>
  );
}
