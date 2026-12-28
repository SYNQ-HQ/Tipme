import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  GIVING_DOCUMENT_TYPES,
  type GivingDocumentKind,
  type GivingDocumentType,
  type GivingVerificationView,
} from '@tipme/contracts';
import { GIVING_COPY } from '@tipme/contracts/copy';
import {
  useOwnerVerification,
  useSentDocuments,
} from '@/app/dashboard/giving/sections/use-verification';
import { useVerificationForm } from '@/app/dashboard/giving/sections/use-verification-form';
import { useLiveEvents } from '@/components/live/live-provider';
import { useOnline } from '@/components/use-online';
import { latestDocument, type VerificationDraft } from '@/lib/giving/get-ready';
import {
  checkTitle,
  dayAndMonth,
  paperLine,
  PAPERS,
  whatIsMissing,
  whyNot,
} from '@/lib/redesign-giving-start';
import { Field } from '~/ui/field';
import {
  Bones,
  Card,
  LoadFailed,
  Pair,
  Panel,
  Problem,
  Slip,
} from '~/ui/parts';
import { Button, TextButton } from '~/ui/press';
import { Screen } from '~/ui/screen';
import { useTheme } from '~/ui/theme';
import { say } from '~/ui/toast';
import { Txt } from '~/ui/type';
import { Nothing } from './branches';
import { useVisits, type Opened } from './page';
import { Paper, pickFile, pickPhoto } from './paper';
import { Acts, Said, SheetActs, Soft } from './parts';

/** TipMe's answer comes with a notice. */
const NOTIFICATIONS_CHANGED = ['notifications.changed'] as const;
const { checkFields: CHECK_FIELDS, verification } = GIVING_COPY.setup;
const { tooBig: TOO_BIG, sending: SENDING } = verification;

/** Sending your details to TipMe. Only the owner may read them or send them. */
export function GivingCheck(opened: Opened) {
  const t = useTheme();
  const { name, status, role, verification: state } = opened.organisation;
  if (status === 'pending' && role === 'owner') return <Owners {...opened} />;
  return (
    <Screen title={checkTitle(opened.organisation)} testID="giving-check">
      {status === 'suspended' ? (
        <Card>
          <Txt kind="lead" color={t.cardInk}>
            Paused by TipMe
          </Txt>
          <Txt kind="small" color={t.cardQuiet}>
            Your page doesn’t take gifts for now.
          </Txt>
          <Acts>
            <Button
              label="Contact TipMe"
              kind="white"
              small
              href="/dashboard/help"
            />
          </Acts>
        </Card>
      ) : status === 'verified' ? (
        <Verified name={name} />
      ) : state === 'submitted' ? (
        <Nothing title="TipMe is checking">
          We’ll email the owner when we’re done.
        </Nothing>
      ) : (
        <Nothing title="The owner sends this">
          {`Only the owner can send ${name}’s details to TipMe.`}
        </Nothing>
      )}
    </Screen>
  );
}

const Verified = ({ name }: { name: string }) => (
  <Nothing title={`TipMe has verified ${name}`}>
    Your page shows the Verified badge.
  </Nothing>
);

function Owners({ organisation, page }: Opened) {
  const { refresh, onChange } = page;
  const { view, setView, retry, onSent } = useOwnerVerification(
    organisation,
    onChange,
  );
  const state = view?.state;
  // While TipMe is checking, its answer can come at any time: read again when a notice arrives and on
  // the way back to this screen.
  const again = async () => {
    if (state === 'submitted') await retry();
  };
  useLiveEvents(NOTIFICATIONS_CHANGED, again, { resync: false });
  useVisits(() => void again());
  // Answered: the rest of the app has to know too.
  const answered =
    state === 'approved' ||
    (state === 'more_needed' && organisation.verification === 'submitted');
  useEffect(() => {
    if (answered) void refresh();
  }, [answered, refresh]);
  return (
    <Screen
      title={checkTitle(organisation)}
      testID="giving-check"
      reads={[{ reload: retry }]}
    >
      {view === undefined ? (
        <Panel>
          <Bones
            heights={[28, 54, 54]}
            label="Loading your details"
            on="sheet"
          />
        </Panel>
      ) : view === null ? (
        <LoadFailed onRetry={retry} />
      ) : view.state === 'approved' ? (
        <Verified name={organisation.name} />
      ) : view.state === 'submitted' ? (
        <>
          <Panel title="We’re checking your details">
            <Soft>
              {`${
                view.submittedAt
                  ? `You sent them on ${dayAndMonth(view.submittedAt)}. `
                  : ''
              }We’ll tell you here and by email. You can keep setting up.`}
            </Soft>
          </Panel>
          <Sent organisationId={organisation.id} view={view} />
        </>
      ) : (
        <>
          {view.state === 'more_needed' && (
            <Panel title="TipMe needs one more thing">
              <Said>
                {view.staffNote ??
                  'Look over your details, then send them again.'}
              </Said>
            </Panel>
          )}
          <Form
            organisation={organisation}
            view={view}
            onView={setView}
            onSent={onSent}
          />
        </>
      )}
    </Screen>
  );
}

function Sent({
  organisationId,
  view,
}: {
  organisationId: string;
  view: GivingVerificationView;
}) {
  const { blobs, sent } = useSentDocuments(
    organisationId,
    view.documents,
    view.requiredDocuments,
  );
  const told = [
    ['Registered name', view.registeredName],
    ['Registration number', view.registrationNumber],
    ['Who to contact', view.contactPerson],
    ['How they act for you', view.authorityNote],
  ].filter(([, value]) => value);
  return (
    <Panel title="What you sent">
      {told.map(([label, value], i) => (
        <Pair key={label} label={label!} first={i === 0}>
          {value}
        </Pair>
      ))}
      <View style={styles.papers}>
        {sent.map(({ kind, document: { id, ...paper } }, i) => (
          <Paper
            key={id}
            first={i === 0}
            title={PAPERS[kind]}
            line={paperLine({
              name: blobs.nameOf(id),
              size: paper.sizeBytes,
              uploadedAt: paper.uploadedAt,
            })}
            type={paper.contentType}
            blob={blobs.blobOf(id)}
            onRetry={
              blobs.stateOf(id) === 'failed' ? () => blobs.retry(id) : undefined
            }
          />
        ))}
      </View>
    </Panel>
  );
}

function Form(props: Parameters<typeof useVerificationForm>[0]) {
  const t = useTheme();
  const { view } = props;
  const form = useVerificationForm(props);
  const { draft, busy, line } = form;
  const online = useOnline();
  // Marked once they press Send; each mark goes when its own thing is put right.
  const [asked, setAsked] = useState(false);
  const missing = asked ? whatIsMissing(view, draft) : {};
  /** What was last tried, so that a failure says which. Null: nothing left this phone. */
  const [tried, setTried] = useState<
    'send' | 'save' | GivingDocumentKind | null
  >(null);
  const failed = line.tone === 'error' ? whyNot(line.text) : '';
  const whole = tried === 'send' || tried === 'save';

  const send = async () => {
    setAsked(true);
    setTried(form.sendable ? 'send' : null);
    if (form.sendable) await form.send();
  };
  const save = async () => {
    setTried('save');
    if (await form.onSave()) say('Saved');
  };
  const add = async (
    kind: GivingDocumentKind,
    pick: () => Promise<File | null>,
  ) => {
    const file = await pick().catch(() => {
      say('We couldn’t open that. Please try another.');
      return null;
    });
    if (!file) return;
    setTried(kind);
    if (await form.upload(kind, file)) say(`${PAPERS[kind]} added`);
  };
  const field = (key: keyof VerificationDraft) => ({
    value: draft[key],
    editable: !busy,
    problem:
      (key === 'registeredName' || key === 'contactPerson'
        ? missing[key]
        : undefined) ??
      (form.errors[key] ? 'We couldn’t read this. Check it.' : undefined),
    onChangeText: (next: string) =>
      form.setDraft((d) => ({ ...d, [key]: next })),
  });
  const marked =
    Object.keys(missing).length > 0 || Object.keys(form.errors).length > 0;
  return (
    <Panel>
      <Field
        label="Registered name"
        maxLength={120}
        autoComplete="off"
        hint="As on your certificate. Your bank account must be in this name too."
        {...field('registeredName')}
      />
      <Field
        label="Registration number (CAC), if you have one"
        maxLength={40}
        autoComplete="off"
        autoCapitalize="characters"
        {...field('registrationNumber')}
      />
      <Field
        label="Who should we contact?"
        maxLength={80}
        autoComplete="name"
        {...field('contactPerson')}
      />
      <Field
        label="Not named on the certificate? Say how they act for you"
        multiline
        maxLength={500}
        hint="You can leave this empty."
        {...field('authorityNote')}
      />
      <View style={styles.papers}>
        <Txt kind="strong" color={t.sheetInk} accessibilityRole="header">
          Papers
        </Txt>
        <Soft>PDF, PNG or JPEG, up to 5 MB each. A clear photo is fine.</Soft>
        {view.requiredDocuments.map((kind, i) => {
          const saved = latestDocument(view, kind);
          const picked = form.pending[kind];
          const title = PAPERS[kind];
          const wrong = form.fileErrors[kind];
          return (
            <Paper
              key={kind}
              first={i === 0}
              title={title}
              line={
                picked
                  ? 'Adding…'
                  : saved
                    ? paperLine({
                        name: form.blobs.nameOf(saved.id),
                        size: saved.sizeBytes,
                        uploadedAt: saved.uploadedAt,
                      })
                    : undefined
              }
              type={
                picked
                  ? (picked.blob.type as GivingDocumentType)
                  : saved?.contentType
              }
              blob={
                picked?.blob ?? (saved ? form.blobs.blobOf(saved.id) : null)
              }
              onRetry={
                saved && !picked && form.blobs.stateOf(saved.id) === 'failed'
                  ? () => form.blobs.retry(saved.id)
                  : undefined
              }
              problem={
                wrong
                  ? wrong === TOO_BIG
                    ? 'That file is over 5 MB. Choose a smaller one.'
                    : wrong
                  : tried === kind && failed
                    ? `We couldn’t add that file. ${failed}`
                    : missing[kind]
              }
            >
              <View style={styles.ways}>
                <Button
                  label={saved ? 'Replace with a photo' : 'Add a photo'}
                  hint={title}
                  kind="quiet"
                  small
                  disabled={busy}
                  onPress={() => void add(kind, pickPhoto)}
                />
                <Button
                  label={saved ? 'Replace with a file' : 'Add a file'}
                  hint={title}
                  kind="quiet"
                  small
                  disabled={busy}
                  onPress={() =>
                    void add(kind, () => pickFile(GIVING_DOCUMENT_TYPES))
                  }
                />
              </View>
            </Paper>
          );
        })}
      </View>
      {form.rereadFailed && (
        <>
          <Problem>It was added, but didn’t show here.</Problem>
          <TextButton
            label="Try again"
            onPress={() => void form.reread()}
            color={t.sheetLink}
          />
        </>
      )}
      {failed && whole ? (
        <Slip title={`We couldn’t ${tried} it.`}>
          <Soft>{`${failed} Everything you typed is still here.`}</Soft>
        </Slip>
      ) : (
        <Problem>{marked ? CHECK_FIELDS : null}</Problem>
      )}
      <SheetActs>
        <Button
          label={
            !online
              ? 'Send when you’re back online'
              : busy && line.text === SENDING
                ? 'Sending…'
                : view.state === 'more_needed'
                  ? 'Send it again'
                  : 'Send to TipMe'
          }
          kind="purple"
          full
          disabled={!online || (busy && line.text !== SENDING)}
          busy={busy && line.text === SENDING}
          onPress={() => void send()}
        />
        <Button
          label="Save for later"
          kind="quiet"
          full
          disabled={busy}
          onPress={() => void save()}
        />
      </SheetActs>
    </Panel>
  );
}

const styles = StyleSheet.create({
  papers: { marginTop: 20 },
  ways: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
