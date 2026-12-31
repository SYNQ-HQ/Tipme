import { useLocalSearchParams, useNavigation } from 'expo-router';
import { useState } from 'react';
import { ListPick } from '~/ui/list';
import { Button } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { noteAct } from './note-acts';

const REASONS = [
  { id: 'abusive', label: 'Abusive or threatening' },
  { id: 'spam', label: 'Spam or advertising' },
  { id: 'other', label: 'Something else' },
] as const;

/** What is wrong with a note. Sent, it leaves the lists and TipMe looks at it. */
export function ReportNote() {
  const { tipId } = useLocalSearchParams<{ tipId: string }>();
  const navigation = useNavigation();
  const [reason, setReason] = useState<(typeof REASONS)[number]['id']>(
    REASONS[0].id,
  );
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    if (await noteAct(tipId, 'report', { reason }))
      navigation.getParent()?.goBack();
    else setBusy(false);
  };
  return (
    <Screen
      title="Report note"
      small
      held={busy}
      testID="report-note"
      foot={
        <Button
          full
          label="Send report"
          busy={busy}
          onPress={() => void send()}
        />
      }
    >
      <ListPick
        options={REASONS.map((one) => ({ ...one, disabled: busy }))}
        value={reason}
        onChange={setReason}
        foot="TipMe looks at it privately, and it leaves your dashboard. The person isn’t told."
      />
    </Screen>
  );
}
